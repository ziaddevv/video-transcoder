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
    console.log(`[Worker] Processing: ${fileName}`);

    // 1. Setup paths
    const localInputPath = path.join(__dirname, '..', 'temp', `input-${fileName}`);
    const localOutputPath = path.join(__dirname, '..', 'temp', `output-${fileName.split('.')[0]}.mp4`);
    
    // Ensure temp folder exists
    if (!fs.existsSync(path.join(__dirname, '..', 'temp'))) {
        fs.mkdirSync(path.join(__dirname, '..', 'temp'));
    }

    try {
      // 2. Download from MinIO
      console.log('Downloading from MinIO...');
      await this.downloadFile('videos', fileName, localInputPath);

      // 3. Convert (The Heavy CPU Task)
      console.log('Starting FFmpeg conversion...');
      await this.runFFmpeg(localInputPath, localOutputPath);

      // 4. Upload Result
      console.log('Uploading processed video...');
      await this.uploadFile('videos', `processed-${fileName.split('.')[0]}.mp4`, localOutputPath);

      console.log('[Success] Video processing complete!');
    } catch (error) {
      console.error('[Error] Processing failed:', error);
      throw error;
    } finally {
      // 5. Cleanup (Always delete temp files!)
      if (fs.existsSync(localInputPath)) fs.unlinkSync(localInputPath);
      if (fs.existsSync(localOutputPath)) fs.unlinkSync(localOutputPath);
    }
  }

  // --- Helper: Download ---
  private async downloadFile(bucket: string, key: string, destination: string) {
    const command = new GetObjectCommand({ Bucket: bucket, Key: key });
    const response = await this.s3Client.send(command);
    const stream = response.Body as Readable;
    await pipeline(stream, fs.createWriteStream(destination));
  }

  // --- Helper: Upload ---
  private async uploadFile(bucket: string, key: string, filePath: string) {
    const fileStream = fs.createReadStream(filePath);
    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: fileStream,
      ContentType: 'video/mp4',
    });
    await this.s3Client.send(command);
  }

  // --- Helper: FFmpeg ---
  private runFFmpeg(input: string, output: string): Promise<void> {
    return new Promise((resolve, reject) => {
      ffmpeg(input)
        .output(output)
        .videoCodec('libx264') // Standard web video codec
        .size('1280x720')      // Resize to 720p
        .on('end', () => resolve())
        .on('error', (err) => reject(err))
        .run();
    });
  }
}