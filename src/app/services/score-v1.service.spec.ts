import { TestBed } from '@angular/core/testing';
import { ScoreV1Service } from './score-v1.service';
import { FlagsDataServiceV1, RaceResultV1 } from './race-results-v1.service';

const TEAMS: Record<string, string> = {
  Norris: 'McLaren',
  Piastri: 'McLaren',
  Verstappen: 'Red Bull',
};

const race = (r: Partial<RaceResultV1>): RaceResultV1 => ({
  race: 'Test',
  id: 0,
  flags: 0,
  drivers: 20,
  winner: 'Norris',
  team: 'McLaren',
  dnfs: [],
  status: 'finished',
  notes: '',
  ...r,
});

describe('ScoreV1Service', () => {
  let service: ScoreV1Service;
  const score = (r: Partial<RaceResultV1>, prediction: object) =>
    service.CalculateSeasonScores([race(r)], { '0': { p: prediction } }, '2026').seasonScores[0][
      'p'
    ];

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: FlagsDataServiceV1,
          useValue: { DriverToTeam: (_y: string, _id: number, d: string) => TEAMS[d] ?? 'unknown' },
        },
      ],
    });
    service = TestBed.inject(ScoreV1Service);
  });

  it('scores exact and near picks', () => {
    const s = score(
      { flags: 2, drivers: 18, winner: 'Norris', dnfs: ['Verstappen'] },
      { flags: 3, drivers: 18, winner: 'Piastri', dnf: 'Verstappen' },
    );
    expect(s).toEqual({ flagScore: 1, driverScore: 3, winnerScore: 1, dnfScore: 3, totalScore: 8 });
  });

  it('scores a 0-flag pick', () => {
    expect(score({ flags: 0 }, { flags: 0, winner: 'Norris' }).flagScore).toBe(3);
    expect(score({ flags: 1 }, { flags: 0, winner: 'Norris' }).flagScore).toBe(1);
  });

  it('gives an untouched placeholder nothing', () => {
    expect(score({ flags: 0 }, { flags: 0, drivers: 0, winner: '', dnf: '' }).totalScore).toBe(0);
  });

  it('scores Nobody only when there were no DNFs', () => {
    expect(score({ dnfs: [] }, { dnf: 'Nobody' }).dnfScore).toBe(3);
    expect(score({ dnfs: ['Verstappen'] }, { dnf: 'Nobody' }).dnfScore).toBe(0);
  });

  it('never treats unknown drivers as teammates', () => {
    expect(score({ dnfs: ['Reserve'] }, { dnf: 'Nobody' }).dnfScore).toBe(0);
    expect(score({ winner: 'Reserve' }, { winner: 'Typo' }).winnerScore).toBe(0);
  });

  it('survives a finished race without predictions', () => {
    expect(() => service.CalculateSeasonScores([race({})], {}, '2026')).not.toThrow();
  });
});
