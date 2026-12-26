import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { MAX_DESCRIPTION_LENGTH } from '../../common/limits';
import { DiscoverImportDto } from './discover.dto';

describe('DiscoverImportDto limits', () => {
  const pipe = new ValidationPipe({ whitelist: true, transform: true });
  const parse = (extra: object): Promise<DiscoverImportDto> =>
    pipe.transform(
      { source: 'indeed', sourceJobId: '1', company: 'Acme', position: 'Analyst', ...extra },
      { type: 'body', metatype: DiscoverImportDto },
    );

  it('trims long scraped text instead of failing the import', async () => {
    const dto = await parse({ description: 'x'.repeat(50_000), company: 'c'.repeat(500), location: 'l'.repeat(500) });
    expect(dto.description).toHaveLength(MAX_DESCRIPTION_LENGTH);
    expect(dto.company).toHaveLength(200);
    expect(dto.location).toHaveLength(200);
  });

  it('leaves normal and omitted values alone', async () => {
    const dto = await parse({ description: 'Short' });
    expect(dto.description).toBe('Short');
    expect(dto.location).toBeUndefined();
  });

  it('rejects an over-long URL and non-string text', async () => {
    await expect(parse({ jobUrl: 'h'.repeat(2049) })).rejects.toThrow();
    await expect(parse({ description: { a: 1 } })).rejects.toThrow();
  });
});
