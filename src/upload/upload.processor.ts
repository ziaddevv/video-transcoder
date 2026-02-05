import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';
import * as ffmpeg from 'fluent-ffmpeg';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';

interface Resolution {
  name: string;
  width: number;
  height: number;
  bitrate: string;
  audioBitrate: string;
}

const RESOLUTIONS: Resolution[] = [
  { name: '1080p', width: 1920, height: 1080, bitrate: '5000k', audioBitrate: '192k' },
  { name: '720p', width: 1280, height: 720, bitrate: '2500k', audioBitrate: '128k' },
  { name: '480p', width: 854, height: 480, bitrate: '1000k', audioBitrate: '96k' },
  { name: '360p', width: 640, height: 360, bitrate: '600k', audioBitrate: '64k' },
];

@Processor('transcoding')
export class UploadProcessor extends WorkerHost {
  private readonly s3Client: S3Client;
  private readonly bucket: string;

  constructor(private configService: ConfigService) {
    super();
    this.bucket = this.configService.get<string>('S3_BUCKET');
    this.s3Client = new S3Client({
      region: this.configService.get<string>('S3_REGION'),
      endpoint: this.configService.get<string>('S3_ENDPOINT'),
      credentials: {
        accessKeyId: this.configService.get<string>('S3_ACCESS_KEY'),
        secretAccessKey: this.configService.get<string>('S3_SECRET_KEY'),
      },
      forcePathStyle: true,
    });
  }

  async process(job: Job<any, any, string>): Promise<any> {
    const fileName = job.data.fileName;
    const baseName = fileName.split('.')[0];

    console.log(`[Worker] Processing multi-resolution HLS for: ${fileName}`);

    const tempDir = path.join(__dirname, '..', 'temp');
    const outputDir = path.join(tempDir, baseName);
    const localInputPath = path.join(tempDir, `input-${fileName}`);

    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir);
    if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

    try {
      console.log('Downloading raw file...');
      await this.downloadFile(this.bucket, fileName, localInputPath);
      await job.updateProgress(10);

      console.log('Converting to multi-resolution HLS...');
      for (let i = 0; i < RESOLUTIONS.length; i++) {
        const resolution = RESOLUTIONS[i];
        console.log(`Processing ${resolution.name}...`);
        await this.runFFmpegHLS(localInputPath, outputDir, resolution);
        await job.updateProgress(10 + ((i + 1) * 20));
      }

      console.log('Generating master playlist...');
      this.generateMasterPlaylist(outputDir);

      console.log('Uploading HLS segments...');
      await this.uploadDirectory(outputDir, baseName);
      await job.updateProgress(100);

      console.log(`[Success] Multi-resolution HLS generated at: ${baseName}/master.m3u8`);
    } catch (error) {
      console.error('[Error] Processing failed:', error);
      throw error;
    } finally {
      if (fs.existsSync(localInputPath)) fs.unlinkSync(localInputPath);
      if (fs.existsSync(outputDir)) {
        fs.rmSync(outputDir, { recursive: true, force: true });
      }
    }
  }

  private async downloadFile(bucket: string, key: string, destination: string) {
    const command = new GetObjectCommand({ Bucket: bucket, Key: key });
    const response = await this.s3Client.send(command);
    await pipeline(response.Body as Readable, fs.createWriteStream(destination));
  }

  private async uploadFile(bucket: string, key: string, filePath: string) {
    const fileStream = fs.createReadStream(filePath);
    const contentType = key.endsWith('.m3u8')
      ? 'application/x-mpegURL'
      : 'video/MP2T';

    await this.s3Client.send(new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: fileStream,
      ContentType: contentType,
    }));
  }

  private async uploadDirectory(dir: string, baseName: string) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await this.uploadDirectory(fullPath, `${baseName}/${entry.name}`);
      } else {
        await this.uploadFile(this.bucket, `${baseName}/${entry.name}`, fullPath);
      }
    }
  }

  private generateMasterPlaylist(outputDir: string) {
    let playlist = '#EXTM3U\n#EXT-X-VERSION:3\n';

    for (const res of RESOLUTIONS) {
      const bandwidth = parseInt(res.bitrate) * 1000;
      playlist += `#EXT-X-STREAM-INF:BANDWIDTH=${bandwidth},RESOLUTION=${res.width}x${res.height}\n`;
      playlist += `${res.name}/index.m3u8\n`;
    }

    fs.writeFileSync(path.join(outputDir, 'master.m3u8'), playlist);
  }

  private runFFmpegHLS(input: string, outputDir: string, resolution: Resolution): Promise<void> {
    const resDir = path.join(outputDir, resolution.name);
    if (!fs.existsSync(resDir)) fs.mkdirSync(resDir, { recursive: true });

    return new Promise((resolve, reject) => {
      ffmpeg(input)
        .output(path.join(resDir, 'index.m3u8'))
        .outputOptions([
          '-hls_time 10',
          '-hls_list_size 0',
          '-f hls',
          `-b:v ${resolution.bitrate}`,
          `-b:a ${resolution.audioBitrate}`,
          '-preset fast',
        ])
        .videoCodec('libx264')
        .audioCodec('aac')
        .size(`${resolution.width}x${resolution.height}`)
        .on('end', () => resolve())
        .on('error', (err) => reject(err))
        .run();
    });
  }
}