import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';
import * as ffmpeg from 'fluent-ffmpeg';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';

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

    console.log(`[Worker] Processing HLS for: ${fileName}`);

    const tempDir = path.join(__dirname, '..', 'temp');
    const outputDir = path.join(tempDir, baseName);
    const localInputPath = path.join(tempDir, `input-${fileName}`);

    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir);
    if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir);

    try {
      console.log('Downloading raw file...');
      await this.downloadFile(this.bucket, fileName, localInputPath);

      console.log('Converting to HLS...');
      await this.runFFmpegHLS(localInputPath, outputDir);

      console.log('Uploading HLS segments...');
      const files = fs.readdirSync(outputDir);

      for (const file of files) {
        const filePath = path.join(outputDir, file);
        await this.uploadFile(this.bucket, `${baseName}/${file}`, filePath);
      }

      console.log(`[Success] HLS generated at: videos/${baseName}/index.m3u8`);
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

  private runFFmpegHLS(input: string, outputDir: string): Promise<void> {
    return new Promise((resolve, reject) => {
      ffmpeg(input)
        .output(path.join(outputDir, 'index.m3u8'))
        .outputOptions([
          '-hls_time 10',
          '-hls_list_size 0',
          '-f hls'
        ])
        .videoCodec('libx264')
        .audioCodec('aac')
        .size('1280x720')      // 720p Standard
        .on('end', () => resolve())
        .on('error', (err) => reject(err))
        .run();
    });
  }
}