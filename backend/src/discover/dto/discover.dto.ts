import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { JobSource, JobType } from '@prisma/client';
import { MAX_DESCRIPTION_LENGTH } from '../../common/limits';

// Scraped text can run long; trim it so the import still succeeds.
const Truncate = (max: number) =>
  Transform(({ value }) => (typeof value === 'string' ? value.slice(0, max) : value));

// Sites JobSpy supports for search. `manual` is excluded — it's only valid for tracker entries.
export const DISCOVER_SITES = [
  JobSource.linkedin,
  JobSource.indeed,
  JobSource.glassdoor,
  JobSource.google,
  JobSource.ziprecruiter,
] as const;
export type DiscoverSite = (typeof DISCOVER_SITES)[number];

export class DiscoverSearchDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(5)
  @IsEnum(JobSource, { each: true })
  sites!: DiscoverSite[];

  @IsString() @MaxLength(200)
  searchTerm!: string;

  @IsOptional() @IsString() @MaxLength(200)
  location?: string;

  @IsOptional() @IsInt() @Min(1) @Max(200)
  resultsWanted?: number;

  // For the frontend "Load more" pagination — skip the first N results.
  @IsOptional() @IsInt() @Min(0)
  offset?: number;

  @IsOptional() @IsInt() @Min(1)
  hoursOld?: number;

  @IsOptional() @IsBoolean()
  isRemote?: boolean;

  @IsOptional() @IsString()
  jobType?: string;
}

export class DiscoverImportDto {
  @IsEnum(JobSource)
  source!: DiscoverSite;

  @IsString() @MaxLength(2048)
  sourceJobId!: string;

  @Truncate(200) @IsString() @MaxLength(200)
  company!: string;

  @Truncate(200) @IsString() @MaxLength(200)
  position!: string;

  @IsOptional() @IsString() @MaxLength(2048)
  jobUrl?: string;

  // Domain of the company's website, when JobSpy returns one. Strong dedup signal for the
  // CompaniesService cache lookup — bypasses the normalized-name match when present.
  @IsOptional() @IsString() @MaxLength(2048)
  companyUrl?: string;

  @IsOptional() @Truncate(200) @IsString() @MaxLength(200)
  location?: string;

  @IsOptional() @IsInt()
  salaryMin?: number;

  @IsOptional() @IsInt()
  salaryMax?: number;

  @IsOptional() @IsString() @MaxLength(10)
  salaryCurrency?: string;

  @IsOptional() @IsBoolean()
  remote?: boolean;

  @IsOptional() @Truncate(MAX_DESCRIPTION_LENGTH) @IsString() @MaxLength(MAX_DESCRIPTION_LENGTH)
  description?: string;

  @IsOptional() @IsEnum(JobType)
  jobType?: JobType;
}
