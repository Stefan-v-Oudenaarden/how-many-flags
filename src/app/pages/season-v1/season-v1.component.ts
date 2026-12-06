import { CommonModule } from '@angular/common';
import { Component, computed, effect, inject, input, signal, TemplateRef } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';

import {
  lucideAlertTriangle,
  lucideCircleCheckBig,
  lucideHourglass,
  lucidePlusCircle,
  lucideXSquare,
} from '@ng-icons/lucide';
import { DialogService } from '@ngneat/dialog';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmEmptyImports } from '@spartan-ng/helm/empty';
import { HlmIcon } from '@spartan-ng/helm/icon';
import { HlmSkeletonImports } from '@spartan-ng/helm/skeleton';
import { HlmTabsImports } from '@spartan-ng/helm/tabs';

import { RaceViewV1Component } from '../../components/race-view-v1/race-view-v1.component';
import { SeasonReplayV1Component } from '../../components/season-replay-v1/season-replay-v1.component';
import { ScoreblockHeroV1Component } from '../../components/scoreblock-hero-v1/scoreblock-hero-v1.component';
import { ScoreblockV1Component } from '../../components/scoreblock-v1/scoreblock-v1.component';
import { TopNavComponent } from '../../components/top-nav/top-nav.component';
import { AvatarService } from '../../services/avatar.service';
import {
  DataSetsV1,
  FlagsDataServiceV1,
  RacePredictionsV1,
  RaceResultV1,
} from '../../services/race-results-v1.service';
import {
  racePredictionScores,
  ScoreV1Service,
  seasonPredictionScores,
  seasonRaceRatings,
  totalPredictionScores,
} from '../../services/score-v1.service';

@Component({
  selector: 'app-season-2025',
  imports: [
    CommonModule,

    HlmCardImports,
    TopNavComponent,
    HlmTabsImports,
    ScoreblockHeroV1Component,
    ScoreblockV1Component,
    RaceViewV1Component,
    SeasonReplayV1Component,
    HlmIcon,
    NgIcon,
    HlmEmptyImports,
    HlmSkeletonImports,
  ],
  providers: [
    provideIcons({
      lucideCircleCheckBig,
      lucideHourglass,
      lucideAlertTriangle,
      lucidePlusCircle,
      lucideXSquare,
    }),
  ],
  templateUrl: './season-v1.component.html',
  styleUrl: './season-v1.component.css',
})
export class SeasonV1Component {
  readonly id = input<string>();

  public raceDataService = inject(FlagsDataServiceV1);
  public avatars = inject(AvatarService);
  public scoreService = inject(ScoreV1Service);
  private dialogService = inject(DialogService);

  public selectedRaceId = signal<string>('0');
  public selectedYear = computed<string>(() => {
    let id = this.id();
    let recentYear = this.raceDataService.years[this.raceDataService.years.length - 1];

    if (!id) {
      return recentYear;
    }

    if (this.raceDataService.years.indexOf(id) !== -1) {
      return id;
    }

    return recentYear;
  });
  public seasonFinished = computed(
    () => this.raceDataService.Datasets()[this.selectedYear()].finished,
  );
  public raceIds = signal<{ name: string; id: string }[]>([]);
  public seasonScores = signal<seasonPredictionScores>({});
  public totalScores = signal<totalPredictionScores>({});
  public raceRatings = signal<seasonRaceRatings>({});
  // Top 3 distinct ratings in green, bottom 3 in red; most vivid at the extremes. Ties share a shade.
  public raceRatingClass = computed(() => {
    const TOP = ['text-green-500 font-bold', 'text-green-600', 'text-green-700'];
    const BOTTOM = ['text-red-500 font-bold', 'text-red-600', 'text-red-700'];
    const ratings = this.raceRatings();
    const distinct = [...new Set(Object.values(ratings).filter((r) => !Number.isNaN(r)))].sort(
      (a, b) => b - a,
    );
    const classes: Record<string, string> = {};
    for (const [id, r] of Object.entries(ratings)) {
      const fromTop = distinct.indexOf(r);
      const fromBottom = distinct.length - 1 - fromTop;
      classes[id] = TOP[fromTop] ?? BOTTOM[fromBottom] ?? '';
    }
    return classes;
  });
  // CDK Breakpoints.Small/XSmall upper bound.
  private smallPhoneQuery = matchMedia('(max-width: 959.98px)');

  public lastRaceScores = signal<racePredictionScores>({});
  public lastRaceResults = signal<RaceResultV1>({} as any);
  public lastRacePrediction = signal<RacePredictionsV1>({});
  public lastRaceParticipants = signal<string[]>([]);
  // Final standings don't show last-race "+N" gains.
  public standingsLastRaceScores = computed(() =>
    this.seasonFinished() ? undefined : this.lastRaceScores(),
  );

  public displayedRaceScores = signal<racePredictionScores>({});
  public displayedRaceResults = signal<RaceResultV1>({} as any);
  public displayedRacePrediction = signal<RacePredictionsV1>({});
  public displayedRaceParticipants = signal<string[]>([]);

  public dataLoaded = false;

  constructor() {
    effect(() => {
      this.UpdateData(this.raceDataService.Datasets());
    });
  }

  ngOnInit() {}

  UpdateData(data: DataSetsV1) {
    let raceIds: { name: string; id: string }[] = [];

    const races = data[this.selectedYear()].results;
    const keys = Object.keys(races);
    let completedRaceKeys: number[] = [];

    for (let key of keys) {
      let race = races[+key];
      raceIds.push({ id: key, name: race.race || (+key + 1).toString() });

      if (race.status === 'finished') {
        completedRaceKeys.push(race.id);
      }
    }

    if (
      Object.keys(data[this.selectedYear()].results).length === 0 ||
      Object.keys(data[this.selectedYear()].predictions).length === 0
    ) {
      //No data to work with.
      return;
    }

    this.CalculateSeasonScores();
    this.raceIds.set(raceIds);

    this.lastRacePrediction.set({});
    this.lastRaceParticipants.set([]);
    this.lastRaceResults.set({} as any);
    this.lastRaceScores.set({});

    if (completedRaceKeys.length === 0) {
      return;
    }

    const lastRaceId = completedRaceKeys[completedRaceKeys.length - 1];

    this.lastRacePrediction.set(data[this.selectedYear()].predictions[lastRaceId]);
    this.lastRaceParticipants.set(Object.keys(this.lastRacePrediction()));
    this.lastRaceResults.set(races[lastRaceId]);

    this.lastRaceScores.set(this.seasonScores()[lastRaceId]);
  }

  CalculateSeasonScores() {
    const data = this.raceDataService.Datasets();
    const races = data[this.selectedYear()].results;
    const racePredictions = data[this.selectedYear()].predictions;

    let scores = this.scoreService.CalculateSeasonScores(
      races,
      racePredictions,
      this.selectedYear(),
    );

    this.seasonScores.set(scores.seasonScores);
    this.totalScores.set(scores.totalScores);
    this.raceRatings.set(scores.seasonRatings);
  }

  listToHtmlString(items: string[]): string {
    if (items.length === 0) {
      return 'None';
    }

    return items.join(', ');
  }

  openRaceModalToRace(race: string, tpl: TemplateRef<any>) {
    if (this.raceDataService.Datasets()[this.selectedYear()].results[+race].status === 'ready') {
      return;
    }

    this.displayedRaceResults.set(
      this.raceDataService.Datasets()[this.selectedYear()].results[+race],
    );

    this.displayedRaceScores.set(this.seasonScores()[race]);

    this.displayedRacePrediction.set(
      this.raceDataService.Datasets()[this.selectedYear()].predictions[+race],
    );

    this.displayedRaceParticipants.set(Object.keys(this.displayedRacePrediction()));

    if (this.smallPhoneQuery.matches) {
      this.dialogService.open(tpl, {
        size: 'fullScreen',
        id: 'raceViewModal',
        windowClass: 'padding-override',
      });
    } else {
      this.dialogService.open(tpl, {
        width: '80vw',
        height: '85vh',
        id: 'raceViewModal',
      });
    }
  }
}
