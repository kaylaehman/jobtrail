import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { JobSource, JobStatus, JobType } from '@prisma/client';

export class CreateJobDto {
  @IsString() @MinLength(1) @MaxLength(200)
  company!: string;

  @IsString() @MinLength(1) @MaxLength(200)
  position!: string;

  @IsOptional() @IsEnum(JobSource)
  source?: JobSource;

  @IsOptional() @IsString()
  sourceJobId?: string;

  @IsOptional() @IsString() @MaxLength(2048)
  jobUrl?: string;

  @IsOptional() @IsString() @MaxLength(2048)
  applicationPortalUrl?: string;

  @IsOptional() @IsString() @MaxLength(200)
  location?: string;

  @IsOptional() @IsInt()
  salaryMin?: number;

  @IsOptional() @IsInt()
  salaryMax?: number;

  @IsOptional() @IsString() @MaxLength(10)
  salaryCurrency?: string;

  @IsOptional() @IsBoolean()
  remote?: boolean;

  // Capped so the unauthenticated create path can't be used to store/NLP huge blobs.
  @IsOptional() @IsString() @MaxLength(20_000)
  description?: string;

  @IsOptional() @IsEnum(JobType)
  jobType?: JobType;

  @IsOptional() @IsEnum(JobStatus)
  status?: JobStatus;

  @IsOptional() @IsISO8601()
  appliedAt?: string;

  @IsOptional() @IsISO8601()
  deadline?: string;

  @IsOptional() @IsArray() @IsString({ each: true })
  tags?: string[];
}
