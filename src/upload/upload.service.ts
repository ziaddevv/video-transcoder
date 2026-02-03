import { Injectable } from '@nestjs/common';
import { CreateUploadDto } from './dto/create-upload.dto';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { InjectQueue } from '@nestjs/bullmq';  
import { Queue } from 'bullmq';  
@Injectable()
export class UploadService {
  private s3Client = new S3Client({
    region: 'us-east-1', // MinIO doesn't care, but SDK needs it
    endpoint: 'http://127.0.0.1:9005', // Local MinIO API Port
    credentials: {
      accessKeyId: 'admin',
      secretAccessKey: 'password123',
    },
    forcePathStyle: true, // Required for MinIO
  });
  constructor(@InjectQueue('transcoding') private transcodingQueue: Queue) {}

  async create(createUploadDto: CreateUploadDto) {
    const fileName = createUploadDto.fileName;
    
    // 1. Create the command (The "Action" we want to allow)
    const command = new PutObjectCommand({
      Bucket: 'videos',
      Key: fileName,
      ContentType: createUploadDto.fileType,
    });

    // 2. Generate the Presigned URL (The "Permission Slip")
    // This gives the frontend a temporary link to upload directly to MinIO
    const url = await getSignedUrl(this.s3Client, command, { expiresIn: 3600 });

    return {
      fileName,
      uploadUrl: url, // <--- The magic link
      method: 'PUT',
    };
  }

  async startTranscoding(fileName: string) {
    await this.transcodingQueue.add('transcode', {
      fileName: fileName,
    });

    return { message: 'Job added to queue', fileName };
  }

  findAll() {
    return `This action returns all uploads`;
  }
}