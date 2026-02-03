import { Controller, Post, Body, Get } from '@nestjs/common';
import { UploadService } from './upload.service';
import { CreateUploadDto } from './dto/create-upload.dto';

@Controller('upload')
export class UploadController {
  constructor(private readonly uploadService: UploadService) {}

  @Post()
  create(@Body() createUploadDto: CreateUploadDto) {
    return this.uploadService.create(createUploadDto);
  }

  @Post('transcode')
  async transcode(@Body() data: { fileName: string }) {
    return this.uploadService.startTranscoding(data.fileName);
  }

  @Get()
  findAll() {
    return this.uploadService.findAll();
  }
}