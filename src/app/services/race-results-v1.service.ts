import { inject, Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { forkJoin } from 'rxjs';

export type DriverV1 = {
  name: string;
  team: string;
};

export type DriversTableV1 = DriverV1[];

export type DriverTableOverrideV1 = {
  ids: number[];
  driver: string;
  team: string;
};

export type DriversTableOverridesV1 = DriverTableOverrideV1[];

export type SeasonResultV1 = RaceResultV1[];

export type RaceResultV1 = {
  race: string;
  title?: string;
  id: number;
  flags: number;
  drivers: number;
  winner: string;
  team: string;
  dnfs: string[];
  status: 'ready' | 'started' | 'finished' | 'cancelled';
  notes: string;
};

export type RaceResultPredictionV1 = {
  flags?: number;
  drivers?: number;
  winner?: string;
  dnf?: string;
  rating?: number;
};

export interface RacePredictionsV1 {
  [key: string]: RaceResultPredictionV1;
}

export interface SeasonPredictionsV1 {
  [key: string]: RacePredictionsV1;
}

export interface DataSetV1 {
  predictions: SeasonPredictionsV1;
  results: SeasonResultV1;
  driversWithTeams: DriversTableV1;
  drivers: string[];
  teams: string[];
  driverOverrides: DriversTableOverridesV1;
  finished: boolean;
}

export interface DataSetsV1 {
  [key: string]: DataSetV1;
}

type YearDataV1 = {
  finished?: boolean;
  predictions: SeasonPredictionsV1;
  results: SeasonResultV1;
};

function BuildDataSet(
  data: YearDataV1,
  driversWithTeams: DriversTableV1,
  driverOverrides: DriversTableOverridesV1,
): DataSetV1 {
  const drivers = [...new Set(driversWithTeams.map((d) => d.name))].sort();
  drivers.push('Nobody');

  return {
    predictions: data.predictions,
    results: data.results,
    driversWithTeams,
    drivers,
    teams: [...new Set(driversWithTeams.map((d) => d.team))].sort(),
    driverOverrides,
    finished: data.finished ?? false,
  };
}

@Injectable({
  providedIn: 'root',
})
export class FlagsDataServiceV1 {
  private http = inject(HttpClient);

  public years: string[] = ['2025', '2026'];

  public Datasets = signal<DataSetsV1>({});
  public DataLoaded = signal(false);
  public DataLoadError = signal(false);

  constructor() {
    const empty: DataSetsV1 = {};
    for (const year of this.years) {
      empty[year] = BuildDataSet({ predictions: {}, results: [] }, [], []);
    }
    this.Datasets.set(empty);

    // Wait for every file of every year, then set Datasets once, so response order can't matter.
    forkJoin(
      this.years.map((year) =>
        forkJoin({
          data: this.http.get<YearDataV1>(`data/${year}/data.json`),
          drivers: this.http.get<DriversTableV1>(`data/${year}/drivers.json`),
          overrides: this.http.get<DriversTableOverridesV1>(`data/${year}/driver-overrides.json`),
        }),
      ),
    ).subscribe({
      next: (perYear) => {
        const datasets: DataSetsV1 = {};
        perYear.forEach(({ data, drivers, overrides }, i) => {
          datasets[this.years[i]] = BuildDataSet(data, drivers, overrides);
        });
        this.Datasets.set(datasets);
        this.DataLoaded.set(true);
      },
      error: (err) => {
        console.error('Failed to load season data', err);
        this.DataLoadError.set(true);
      },
    });
  }

  DriverToTeam(year: string, id: number, driver: string): string {
    let override = this.Datasets()[year].driverOverrides.find((or) => {
      return or.ids.includes(id) && or.driver === driver;
    });

    if (override) {
      return override.team;
    }

    return (
      this.Datasets()[year].driversWithTeams.find((pair) => pair.name == driver)?.team || 'unknown'
    );
  }
}
