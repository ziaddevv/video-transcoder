import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { UploadModule } from './upload/upload.module';
import { BullModule } from '@nestjs/bullmq';

@Module({
  imports: [BullModule.forRoot({connection:{host:'localhost',port:6379},}),UploadModule],
  controllers: [AppController],
  providers: [AppService],

})
export class AppModule {}
