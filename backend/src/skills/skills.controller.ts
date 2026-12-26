import { Body, Controller, Post } from '@nestjs/common';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { SkillsService } from './skills.service';

class ExtractDto {
  // MaxLength caps the NLP/regex workload — this endpoint is unauthenticated, so
  // an unbounded description would let a caller drive CPU/memory exhaustion.
  @IsString() @MinLength(1) @MaxLength(20_000)
  description!: string;
}

@Controller('skills')
export class SkillsController {
  constructor(private readonly skills: SkillsService) {}

  // POST /api/skills/extract { description }  → preview chips before saving
  @Post('extract')
  extract(@Body() dto: ExtractDto) {
    return this.skills.extract(dto.description);
  }
}
