import { Module } from '@nestjs/common';
import { UploadService } from './upload.service';
import { UploadController } from './upload.controller';
import { BullModule } from '@nestjs/bullmq'; 

@Module({
  imports: [
    BullModule.registerQueue({
      name: 'transcoding',
    }),
  ],
  controllers: [UploadController],
  providers: [UploadService],
})
export class UploadModule {}