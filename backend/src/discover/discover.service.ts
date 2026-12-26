import { HttpException, Injectable, Logger } from '@nestjs/common';
import axios, { AxiosInstance } from 'axios';
import { JobsService } from '../jobs/jobs.service';
import { CompaniesService } from '../companies/companies.service';
import { MAX_DESCRIPTION_LENGTH } from '../common/limits';
import { DiscoverImportDto, DiscoverSearchDto } from './dto/discover.dto';

// Shape returned by the JobSpy sidecar — keep it loose; the sidecar normalizes the DataFrame.
interface JobSpyResult {
  site: string;
  id: string;
  title: string | null;
  company: string | null;
  location: string | null;
  job_url: string | null;
  description: string | null;
  is_remote: boolean | null;
  min_amount: number | null;
  max_amount: number | null;
  currency: string | null;
  date_posted: string | null;
  job_type: string | null;
}

@Injectable()
export class DiscoverService {
  private readonly logger = new Logger(DiscoverService.name);
  private readonly http: AxiosInstance;

  constructor(
    private readonly jobs: JobsService,
    private readonly companies: CompaniesService,
  ) {
    this.http = axios.create({
      baseURL: process.env.JOBSPY_URL ?? 'http://jobspy:8001',
      timeout: 60_000,
    });
  }

  async search(dto: DiscoverSearchDto) {
    try {
      const { data } = await this.http.post<{ results: JobSpyResult[]; cached: boolean }>(
        '/search',
        {
          site_name: dto.sites,
          search_term: dto.searchTerm,
          location: dto.location,
          results_wanted: dto.resultsWanted ?? 25,
          offset: dto.offset ?? 0,
          hours_old: dto.hoursOld,
          is_remote: dto.isRemote,
          job_type: dto.jobType,
        },
      );
      return data;
    } catch (err) {
      const detail = axios.isAxiosError(err)
        ? err.response?.data?.detail ?? err.message
        : 'unknown jobspy error';
      // Log the real detail server-side, but return a generic message — the raw
      // axios/error text can leak the internal sidecar host/IP (and any proxy creds
      // embedded in a connection error) to the client.
      this.logger.error(`JobSpy search failed: ${detail}`);
      throw new HttpException({ error: 'jobspy_unreachable', message: 'Discover service is unavailable. Try again shortly.' }, 502);
    }
  }

  // LinkedIn search results have no description, and fetching one per result would burn
  // through its rate limit. So fetch it here, only for the job being saved. Best effort:
  // if LinkedIn blocks us the job still saves, and re-saving it later tries again.
  private async fetchLinkedInDescription(sourceJobId: string): Promise<string | undefined> {
    const jobId = /^li-(\d+)$/.exec(sourceJobId)?.[1];
    if (!jobId) return undefined;
    try {
      const { data } = await this.http.post<{ description: string | null }>(
        '/linkedin/description',
        { job_id: jobId },
        { timeout: 15_000 },
      );
      return data.description?.slice(0, MAX_DESCRIPTION_LENGTH) || undefined;
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'unknown error';
      this.logger.warn(`LinkedIn description fetch failed for ${sourceJobId}: ${detail}`);
      return undefined;
    }
  }

  async import(dto: DiscoverImportDto) {
    const description =
      dto.description ||
      (dto.source === 'linkedin' ? await this.fetchLinkedInDescription(dto.sourceJobId) : undefined);

    let app = await this.jobs.upsertFromSource({
      source: dto.source,
      sourceJobId: dto.sourceJobId,
      company: dto.company,
      position: dto.position,
      jobUrl: dto.jobUrl,
      location: dto.location,
      salaryMin: dto.salaryMin,
      salaryMax: dto.salaryMax,
      salaryCurrency: dto.salaryCurrency,
      remote: dto.remote,
      description,
      jobType: dto.jobType,
      status: 'saved',
    });

    // Auto-link the application to its enriched Company row. `confirmed` and `rejected` are
    // explicit user decisions — never overwrite on re-import. Only `auto` (the default for
    // new rows and for never-touched existing rows) gets the auto-resolution treatment.
    if (app.companyMatchStatus === 'auto') {
      const company = await this.companies.findOrCreateByNameOrDomain(dto.company, dto.companyUrl);
      if (app.companyId !== company.id) {
        app = await this.jobs.setCompanyId(app.id, company.id);
      }
      // Fire-and-forget enrichment if the company hasn't been enriched recently. The import
      // response returns immediately — frontend re-fetches Company by id when rendering panels.
      this.companies.enqueueIfStale(company);
    }

    return app;
  }
}
