import { Module } from '@nestjs/common';
import { UploadService } from './upload.service';
import { UploadController } from './upload.controller';
import { BullModule } from '@nestjs/bullmq'; 
import { UploadProcessor } from './upload.processor';
@Module({
  imports: [
    BullModule.registerQueue({
      name: 'transcoding',
    }),
  ],
  controllers: [UploadController],
  providers: [UploadService,UploadProcessor],
})
export class UploadModule {}