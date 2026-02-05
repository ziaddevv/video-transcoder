import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CreateUploadDto } from './dto/create-upload.dto';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';

@Injectable()
export class UploadService {
  private s3Client: S3Client;
  private bucket: string;

  constructor(
    @InjectQueue('transcoding') private transcodingQueue: Queue,
    private configService: ConfigService,
  ) {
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

  async create(createUploadDto: CreateUploadDto) {
    const fileName = createUploadDto.fileName;

    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: fileName,
      ContentType: createUploadDto.fileType,
    });

    const url = await getSignedUrl(this.s3Client, command, { expiresIn: 3600 });

    return {
      fileName,
      uploadUrl: url,
      method: 'PUT',
    };
  }

  async startTranscoding(fileName: string) {
    const job = await this.transcodingQueue.add('transcode', { fileName });

    return { message: 'Job added', jobId: job.id, fileName };
  }

  findAll() {
    return `This action returns all uploads`;
  }

  async getTranscodingJobs() {
    const jobs = await this.transcodingQueue.getJobs(['waiting', 'active', 'completed', 'failed']);
    return Promise.all(jobs.map(async (job) => ({
      id: job.id,
      name: job.name,
      data: job.data,
      status: await job.getState(),
      progress: job.progress,
      timestamp: job.timestamp,
    })));
  }

  async getTranscodingJob(jobId: string) {
    const job = await this.transcodingQueue.getJob(jobId);
    if (!job) {
      throw new NotFoundException('Job not found');
    }
    return {
      id: job.id,
      name: job.name,
      data: job.data,
      status: await job.getState(),
      progress: job.progress,
      timestamp: job.timestamp,
      finishedOn: job.finishedOn,
      failedReason: job.failedReason,
    };
  }

  async deleteTranscodingJob(jobId: string) {
    await this.transcodingQueue.remove(jobId);
    return { message: 'Job removed from queue', jobId };
  }
}