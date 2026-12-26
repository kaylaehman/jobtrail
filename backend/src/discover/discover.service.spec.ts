import axios from 'axios';
import { MAX_DESCRIPTION_LENGTH } from '../common/limits';
import { DiscoverService } from './discover.service';
import { JobsService } from '../jobs/jobs.service';
import { CompaniesService } from '../companies/companies.service';

describe('DiscoverService.import', () => {
  const post = jest.fn();
  beforeEach(() => {
    post.mockReset().mockResolvedValue({ data: { description: null } });
    jest.spyOn(axios, 'create').mockReturnValue({ post } as never);
  });
  afterEach(() => jest.restoreAllMocks());

  const importJob = async (extra: object) => {
    const { jobs, companies } = makeMocks();
    const svc = new DiscoverService(jobs as unknown as JobsService, companies as unknown as CompaniesService);
    await svc.import({ source: 'linkedin', sourceJobId: 'li-123', company: 'Acme', position: 'Engineer', ...extra });
    return jobs.upsertFromSource.mock.calls[0][0].description;
  };

  it('fetches and caps the description when a LinkedIn job is saved without one', async () => {
    post.mockResolvedValue({ data: { description: 'x'.repeat(MAX_DESCRIPTION_LENGTH + 1) } });
    expect(await importJob({})).toHaveLength(MAX_DESCRIPTION_LENGTH);
    expect(post).toHaveBeenCalledWith('/linkedin/description', { job_id: '123' }, { timeout: 15_000 });
  });

  it('still saves the job when the description fetch fails', async () => {
    post.mockRejectedValue(new Error('blocked'));
    expect(await importJob({})).toBeUndefined();
  });

  it('does not fetch for other sites, existing descriptions or unexpected ids', async () => {
    expect(await importJob({ description: 'Have it' })).toBe('Have it');
    await importJob({ source: 'indeed', sourceJobId: 'in-1' });
    await importJob({ sourceJobId: 'https://example.com/1' });
    expect(post).not.toHaveBeenCalled();
  });

  const makeMocks = (appOverrides: Record<string, unknown> = {}) => {
    const jobs = {
      upsertFromSource: jest.fn().mockResolvedValue({ id: 'j1', companyMatchStatus: 'auto', companyId: null, ...appOverrides }),
      setCompanyId: jest.fn().mockImplementation((id, companyId) => Promise.resolve({ id, companyId, companyMatchStatus: 'auto' })),
    };
    const companies = {
      findOrCreateByNameOrDomain: jest.fn().mockResolvedValue({ id: 'c1', name: 'Acme' }),
      enqueueIfStale: jest.fn(),
    };
    return { jobs, companies };
  };

  it('delegates to JobsService.upsertFromSource with status=saved', async () => {
    const { jobs, companies } = makeMocks();
    const svc = new DiscoverService(jobs as unknown as JobsService, companies as unknown as CompaniesService);
    await svc.import({
      source: 'linkedin',
      sourceJobId: 'li-123',
      company: 'Acme',
      position: 'Engineer',
    });
    expect(jobs.upsertFromSource).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'saved', source: 'linkedin', sourceJobId: 'li-123' }),
    );
  });

  it('resolves and links Company when status is auto', async () => {
    const { jobs, companies } = makeMocks();
    const svc = new DiscoverService(jobs as unknown as JobsService, companies as unknown as CompaniesService);
    await svc.import({
      source: 'linkedin',
      sourceJobId: 'li-123',
      company: 'Acme',
      position: 'Engineer',
      companyUrl: 'acme.com',
    });
    expect(companies.findOrCreateByNameOrDomain).toHaveBeenCalledWith('Acme', 'acme.com');
    expect(jobs.setCompanyId).toHaveBeenCalledWith('j1', 'c1');
    expect(companies.enqueueIfStale).toHaveBeenCalled();
  });

  it('skips Company resolution when status is rejected', async () => {
    const { jobs, companies } = makeMocks({ companyMatchStatus: 'rejected' });
    const svc = new DiscoverService(jobs as unknown as JobsService, companies as unknown as CompaniesService);
    await svc.import({
      source: 'linkedin',
      sourceJobId: 'li-123',
      company: 'Acme',
      position: 'Engineer',
    });
    expect(companies.findOrCreateByNameOrDomain).not.toHaveBeenCalled();
    expect(jobs.setCompanyId).not.toHaveBeenCalled();
  });

  it('skips Company resolution when status is confirmed', async () => {
    const { jobs, companies } = makeMocks({ companyMatchStatus: 'confirmed', companyId: 'existing' });
    const svc = new DiscoverService(jobs as unknown as JobsService, companies as unknown as CompaniesService);
    await svc.import({
      source: 'linkedin',
      sourceJobId: 'li-123',
      company: 'Acme',
      position: 'Engineer',
    });
    expect(companies.findOrCreateByNameOrDomain).not.toHaveBeenCalled();
  });
});
