import { IsNotEmpty, IsString, Matches } from 'class-validator';

export class CreateUploadDto {
    @IsString()
    @IsNotEmpty()
    @Matches(/^[\w\-. ]+\.(mp4|webm|mov|avi|mkv)$/i)
    fileName: string;

    @IsString()
    @IsNotEmpty()
    @Matches(/^video\/(mp4|webm|quicktime|x-msvideo|x-matroska)$/)
    fileType: string;
}
