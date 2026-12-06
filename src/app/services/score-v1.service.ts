import { inject, Injectable } from '@angular/core';
import {
  DataSetV1,
  FlagsDataServiceV1,
  SeasonPredictionsV1,
  SeasonResultV1,
} from './race-results-v1.service';

export type seasonPredictionScores = {
  [key: string]: racePredictionScores;
};

export type seasonRaceRatings = {
  [key: string]: number;
};

export type racePredictionScores = {
  [key: string]: predictionScores;
};

export type totalPredictionScores = {
  [key: string]: predictionScores;
};

export type predictionScores = {
  driverScore: number;
  flagScore: number;
  winnerScore: number;
  dnfScore: number;
  totalScore: number;
};

// Round half up to one decimal; toFixed strips float noise (8.35 * 10 = 83.49999999999999).
export const roundRating = (r: number) => Math.round(+(r * 10).toFixed(6)) / 10;

@Injectable({
  providedIn: 'root',
})
export class ScoreV1Service {
  public raceDataService = inject(FlagsDataServiceV1);

  CalculateSeasonScores(races: SeasonResultV1, racePredictions: SeasonPredictionsV1, year: string) {
    var seasonScores: seasonPredictionScores = {};
    var totalScores: totalPredictionScores = {};
    var seasonRatings: seasonRaceRatings = {};

    let participansSet: Set<string> = new Set();

    for (let prediction of Object.keys(racePredictions)) {
      let names = Object.keys(racePredictions[prediction]);
      for (let name of names) {
        participansSet.add(name);
      }
    }

    for (const p of participansSet) {
      totalScores[p] = {
        flagScore: 0,
        driverScore: 0,
        winnerScore: 0,
        dnfScore: 0,
        totalScore: 0,
      };
    }

    for (const race of races) {
      if (race.status !== 'finished') {
        continue;
      }

      var ratings: number[] = [];
      const predictions = racePredictions[race.id] ?? {};
      const racePredictionsScores: racePredictionScores = {};

      var participants = Object.keys(predictions);
      for (let participant of participants) {
        var prediction = predictions[participant];

        if (!prediction) {
          continue;
        }

        let flagScore = 0;
        let driverScore = 0;
        let dnfScore = 0;
        let winnerScore = 0;

        // An untouched "Add race" placeholder (all falsy) is no prediction; otherwise 0 flags is a real pick.
        const untouched =
          !prediction.flags && !prediction.drivers && !prediction.winner && !prediction.dnf;

        if (!untouched && prediction.flags != null) {
          flagScore = this.CalculateFlagsScore(race.flags, prediction.flags);
        }

        if (prediction.drivers) {
          driverScore = this.CalculateDriversScore(race.drivers, prediction.drivers);
        }

        if (prediction.winner) {
          winnerScore = this.CalculateWinnerScore(race.id, race.winner, prediction.winner, year);
        }

        if (prediction.dnf) {
          dnfScore = this.CalculateDNFScore(race.id, race.dnfs, prediction.dnf, year);
        }

        if (prediction.rating) {
          ratings.push(prediction.rating);
        }

        let totalScore = flagScore + driverScore + dnfScore + winnerScore;

        racePredictionsScores[participant] = {
          flagScore,
          driverScore,
          dnfScore,
          winnerScore,
          totalScore,
        };

        totalScores[participant].flagScore += flagScore;
        totalScores[participant].driverScore += driverScore;
        totalScores[participant].dnfScore += dnfScore;
        totalScores[participant].winnerScore += winnerScore;
        totalScores[participant].totalScore += totalScore;
      }

      const ratingsCount = ratings.length;
      const ratingsTotal = ratings.reduce((acc, current) => acc + current, 0);
      var averageRating = ratingsTotal / ratingsCount;

      seasonRatings[race.id] = roundRating(averageRating);
      seasonScores[race.id] = racePredictionsScores;
    }

    return { seasonScores, totalScores, seasonRatings };
  }

  CalculateFlagsScore(target: number, prediction: number): number {
    if (target === prediction) {
      return 3;
    }

    if (Math.abs(target - prediction) == 1) {
      return 1;
    }

    return 0;
  }

  CalculateDriversScore(target: number, prediction: number): number {
    if (target === prediction) {
      return 3;
    }

    if (Math.abs(target - prediction) == 1) {
      return 1;
    }

    return 0;
  }

  CalculateWinnerScore(id: number, target: string, prediction: string, year: string): number {
    if (target === prediction) {
      return 3;
    }

    var targetTeam = this.raceDataService.DriverToTeam(year, id, target);
    var predictionTeam = this.raceDataService.DriverToTeam(year, id, prediction);

    // 'unknown' = not in drivers.json; two unknowns aren't teammates.
    if (targetTeam !== 'unknown' && targetTeam === predictionTeam) {
      return 1;
    }

    return 0;
  }

  CalculateDNFScore(id: number, dnfs: string[], prediction: string, year: string): number {
    if (prediction === 'Nobody' && dnfs.length === 0) {
      return 3;
    }

    if (dnfs.indexOf(prediction) != -1) {
      return 3;
    }

    const dnfTeams = dnfs.map((driver) => this.raceDataService.DriverToTeam(year, id, driver));

    var predictionTeam = this.raceDataService.DriverToTeam(year, id, prediction);

    if (predictionTeam !== 'unknown' && dnfTeams.indexOf(predictionTeam) != -1) {
      return 1;
    }

    return 0;
  }
}
