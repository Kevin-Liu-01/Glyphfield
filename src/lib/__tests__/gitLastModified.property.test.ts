import { beforeEach, describe, expect, it, vi } from 'vitest';

const execFileSync = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', () => ({ execFileSync }));

import { gitLastModified, parseGitLogDates } from '../gitLastModified';
import { fc } from './property';

type Commit = { date: string; files: string[] };

const FILE_NAMES = ['index.mdx', 'connect.mdx', 'layers.mdx', 'skills.mdx', 'a b.mdx', 'ünïcode.mdx'] as const;

const validDateArb = fc.oneof(
  fc.date({ max: new Date('2030-01-01T00:00:00Z'), min: new Date('2020-01-01T00:00:00Z'), noInvalidDate: true }).map((date) => date.toISOString()),
  // git's %cI keeps the committer's offset.
  fc.tuple(fc.integer({ max: 28, min: 10 }), fc.constantFrom('-07:00', '+02:00', 'Z')).map(([day, offset]) => `2026-10-${day}T10:00:00${offset}`),
);
const invalidDateArb = fc.constantFrom('not-a-date', '', '2026-13-45T99:99:99Z');

/** Commits newest first, each listing some of the files. */
function historyArb(dateArb: fc.Arbitrary<string>): fc.Arbitrary<Commit[]> {
  return fc.array(fc.record({
    date: dateArb,
    files: fc.uniqueArray(fc.constantFrom(...FILE_NAMES), { maxLength: FILE_NAMES.length }),
  }), { maxLength: 6, minLength: 1 });
}

function logText(commits: readonly Commit[], directory: string): string {
  return commits.map(({ date, files }) => [`commit:${date}`, '', ...files.map((file) => `${directory}/${file}`)].join('\n')).join('\n\n');
}

/** The date of the newest readable commit that lists the file, or undefined. */
function newestDate(commits: readonly Commit[], file: string): number | undefined {
  for (const { date, files } of commits) {
    const time = new Date(date).getTime();
    if (!Number.isNaN(time) && files.includes(file)) return time;
  }
  return undefined;
}

/**
 * A shallow clone's `git log`: the oldest fetched commit (last in the list) is a fake root that
 * lists every file it contains, unless the call sets log.showRoot=false.
 */
function shallowGit(fetched: readonly Commit[], boundary: Commit, directory: string) {
  return (command: string, args: readonly string[]) => {
    expect(command).toBe('git');
    const hidesRoot = args.some((argument, index) => argument === 'log.showRoot=false' && args[index - 1] === '-c');
    return `${logText([...fetched, hidesRoot ? { ...boundary, files: [] } : boundary], directory)}\n`;
  };
}

let run = 0;

describe('bug 08be2d3-d: a shallow clone does not date pages with its boundary commit', () => {
  beforeEach(() => {
    execFileSync.mockReset();
  });

  it('parseGitLogDates gives each path the date of the first readable commit that lists it', () => {
    fc.assert(fc.property(historyArb(fc.oneof(validDateArb, invalidDateArb)), (commits) => {
      const dates = parseGitLogDates(logText(commits, 'content/docs'));
      for (const file of FILE_NAMES) {
        expect(dates.get(`content/docs/${file}`)?.getTime()).toBe(newestDate(commits, file));
      }
    }));
  });

  it('gitLastModified dates only files changed after the boundary and leaves the rest unknown', () => {
    fc.assert(fc.property(historyArb(validDateArb), fc.record({ date: validDateArb, files: fc.constant<string[]>([...FILE_NAMES]) }), (fetched, boundary) => {
      // gitLastModified caches per directory, so every run reads its own directory.
      const directory = `content/property-${(run += 1)}`;
      execFileSync.mockReset();
      execFileSync.mockImplementation(shallowGit(fetched, boundary, directory));
      for (const file of FILE_NAMES) {
        expect(gitLastModified(`${directory}/${file}`, directory)?.getTime()).toBe(newestDate(fetched, file));
      }
      expect(execFileSync).toHaveBeenCalledTimes(1);
    }));
  });

  it('gitLastModified returns undefined for every file when git fails', () => {
    fc.assert(fc.property(fc.constantFrom('spawn git ENOENT', 'fatal: not a git repository', 'ETIMEDOUT'), fc.constantFrom(...FILE_NAMES), (message, file) => {
      const directory = `content/property-${(run += 1)}`;
      execFileSync.mockImplementation(() => {
        throw new Error(message);
      });
      expect(gitLastModified(`${directory}/${file}`, directory)).toBeUndefined();
    }));
  });
});
