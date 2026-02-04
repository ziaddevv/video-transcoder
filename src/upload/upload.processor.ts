import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import * as fs from 'fs';
import * as path from 'path';
import * as ffmpeg from 'fluent-ffmpeg';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';

@Processor('transcoding')
export class UploadProcessor extends WorkerHost {
  private readonly s3Client = new S3Client({
    region: 'us-east-1',
    endpoint: 'http://127.0.0.1:9005',
    credentials: { accessKeyId: 'admin', secretAccessKey: 'password123' },
    forcePathStyle: true,
  });

  async process(job: Job<any, any, string>): Promise<any> {
    const fileName = job.data.fileName; 
    const baseName = fileName.split('.')[0]; 
    
    console.log(`[Worker] Processing HLS for: ${fileName}`);

    // Setup Folders
    const tempDir = path.join(__dirname, '..', 'temp');
    const outputDir = path.join(tempDir, baseName); 
    const localInputPath = path.join(tempDir, `input-${fileName}`);

    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir);
    if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir);

    try {
      console.log('Downloading raw file...');
      await this.downloadFile('videos', fileName, localInputPath);

      // convert to HLS 
      console.log('Converting to HLS...');
      // Output: /temp/movie/index.m3u8 (and index0.ts, index1.ts...)
      await this.runFFmpegHLS(localInputPath, outputDir);

      // upload ALL generated files to MinIO
      console.log('Uploading HLS segments...');
      const files = fs.readdirSync(outputDir); 
      
      for (const file of files) {
        const filePath = path.join(outputDir, file);
        // upload to: videos/movie/index.m3u8
        await this.uploadFile('videos', `${baseName}/${file}`, filePath);
      }

      console.log(`[Success] HLS generated at: videos/${baseName}/index.m3u8`);
    } catch (error) {
      console.error('[Error] Processing failed:', error);
      throw error;
    } finally {
      // 5. Cleanup
      if (fs.existsSync(localInputPath)) fs.unlinkSync(localInputPath);
      if (fs.existsSync(outputDir)) {
        fs.rmSync(outputDir, { recursive: true, force: true });
      }
    }
  }

  // helpers

  private async downloadFile(bucket: string, key: string, destination: string) {
    const command = new GetObjectCommand({ Bucket: bucket, Key: key });
    const response = await this.s3Client.send(command);
    await pipeline(response.Body as Readable, fs.createWriteStream(destination));
  }

  private async uploadFile(bucket: string, key: string, filePath: string) {
    const fileStream = fs.createReadStream(filePath);
    // Auto-detect Content-Type based on extension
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
        .output(path.join(outputDir, 'index.m3u8')) // The Playlist file
        .outputOptions([
          '-hls_time 10',      // 10-second chunks
          '-hls_list_size 0',  // Include all chunks in playlist
          '-f hls'             // Format: HLS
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