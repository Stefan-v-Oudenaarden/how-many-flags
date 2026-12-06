import { DecimalPipe } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucidePause, lucidePlay, lucideRotateCcw } from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmIcon } from '@spartan-ng/helm/icon';
import { LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import { LabelLayout } from 'echarts/features';
import { SVGRenderer } from 'echarts/renderers';
import confetti from 'canvas-confetti';

import { AvatarService } from '../../services/avatar.service';
import { SeasonResultV1 } from '../../services/race-results-v1.service';
import { seasonPredictionScores } from '../../services/score-v1.service';

// Validated categorical palette (dataviz reference, light mode), assigned in fixed player order.
const SERIES_COLOURS = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'];
const BASELINE_PLAYER = 'Pidgeons';
const BASELINE_COLOUR = '#8a8984';

// Per race: points count up and lines grow, then the standings reshuffle, then a short rest.
const COUNT_MS = 800;
const SHUFFLE_MS = 400; // keep in sync with .standing-row transition
const REST_MS = 200;

// Fixed plot margins (px) so the slider below can line up with the plot area exactly.
const PLOT_LEFT = 36; // y-axis labels
const PLOT_RIGHT = 120; // end labels; the play controls sit in this column

echarts.use([LineChart, GridComponent, TooltipComponent, LabelLayout, SVGRenderer]);

type Series = { name: string; colour: string; dashed: boolean; cumulative: number[] };
type Point = [race: number, total: number];
type TooltipParam = { seriesName: string; value: Point; color: string };

/**
 * Every race is always a data point; races after `k` sit on the head at race `k`.
 * ECharts only animates points that already exist (appended points pop in), so stepping to
 * k + 1 moves an existing point from the head to its real spot and the line grows.
 */
function pointsUpTo(s: Series, k: number): Point[] {
  return s.cumulative.map((v, j) => (j <= k ? [j, v] : [k, s.cumulative[k]]));
}

@Component({
  selector: 'app-season-replay-v1',
  imports: [DecimalPipe, HlmButtonImports, HlmIcon, NgIcon],
  providers: [provideIcons({ lucidePlay, lucidePause, lucideRotateCcw })],
  templateUrl: './season-replay-v1.component.html',
  styleUrl: './season-replay-v1.component.css',
})
export class SeasonReplayV1Component {
  public seasonScores = input.required<seasonPredictionScores>();
  public results = input.required<SeasonResultV1>();
  /** Only a finished season gets the end-of-replay celebration. */
  public seasonFinished = input(false);

  public avatars = inject(AvatarService);

  readonly PLOT_LEFT = PLOT_LEFT;
  readonly PLOT_RIGHT = PLOT_RIGHT;

  /** Fractional race position: 0 = before the first race, N = after the last. */
  public progress = signal<number | null>(null);
  public playing = signal(false);

  public races = computed(() =>
    this.results()
      .filter((r) => r.status === 'finished')
      .sort((a, b) => a.id - b.id),
  );
  public raceCount = computed(() => this.races().length);

  /** Shows the full season until someone presses play or scrubs. */
  public t = computed(() => this.progress() ?? this.raceCount());

  public series = computed<Series[]>(() => {
    const scores = this.seasonScores();
    const races = this.races();

    const names = new Set<string>();
    for (const race of races) {
      Object.keys(scores[race.id] ?? {}).forEach((n) => names.add(n));
    }

    // Fixed order (AvatarService order, then alphabetical) so colour follows the player, never the rank.
    const known = [...this.avatars.Avatars.keys()];
    const ordered = [...names].sort((a, b) => {
      const ia = known.indexOf(a) === -1 ? Infinity : known.indexOf(a);
      const ib = known.indexOf(b) === -1 ? Infinity : known.indexOf(b);
      return ia - ib || a.localeCompare(b);
    });

    let slot = 0;
    return ordered.map((name) => {
      const cumulative = [0];
      for (const race of races) {
        const gained = scores[race.id]?.[name]?.totalScore ?? 0;
        cumulative.push(cumulative[cumulative.length - 1] + gained);
      }
      const baseline = name === BASELINE_PLAYER;
      return {
        name,
        cumulative,
        dashed: baseline,
        colour: baseline ? BASELINE_COLOUR : SERIES_COLOURS[slot++ % SERIES_COLOURS.length],
      };
    });
  });

  /**
   * Scores count up continuously; ranks only change once a race is fully counted.
   * Rows stay in fixed series order: only `rank` (→ translateY) moves them, because letting
   * @for reorder the DOM restarts the CSS transitions.
   */
  public standings = computed(() => {
    const t = this.t();
    const settled = Math.floor(t);
    const series = this.series();
    const byRank = [...series].sort(
      (a, b) => b.cumulative[settled] - a.cumulative[settled] || a.name.localeCompare(b.name),
    );
    // Podium places share ties, same as the season leaderboard: 1-3 by distinct score, 0 = none.
    const topThree = [...new Set(byRank.map((s) => s.cumulative[settled]))].slice(0, 3);
    return series.map((s) => ({
      ...s,
      rank: byRank.indexOf(s),
      place: topThree.indexOf(s.cumulative[settled]) + 1,
      score: Math.round(this.valueAt(s, t)),
    }));
  });

  /** Set when a replay started with Play reaches the end: confetti, crown and medals. */
  public celebrating = signal(false);

  public currentLabel = computed(() => {
    const i = Math.floor(this.t());
    return i === 0 ? 'Season start' : `After ${this.races()[i - 1].race}`;
  });

  /**
   * Race the chart shows up to. While playing it leads to the race being approached, so ECharts
   * animates each segment over the same MS_PER_RACE the standings take to count up to it.
   */
  private chartRace = computed(() =>
    this.playing() ? Math.ceil(this.t()) : Math.round(this.t()),
  );

  private chartEl = viewChild.required<ElementRef<HTMLDivElement>>('chart');
  private chart = signal<echarts.ECharts | null>(null);
  private rafId = 0;
  private timeoutId?: ReturnType<typeof setTimeout>;

  constructor() {
    afterNextRender(() => {
      const el = this.chartEl().nativeElement;
      const chart = echarts.init(el, null, { renderer: 'svg' });
      const resize = new ResizeObserver(() => chart.resize());
      resize.observe(el);
      this.chart.set(chart);

      this.destroyRef.onDestroy(() => {
        resize.disconnect();
        chart.dispose();
      });
    });

    // Rebuild axes/series when the season data changes (e.g. switching years).
    effect(() => {
      const chart = this.chart();
      if (!chart) return;
      chart.setOption(this.baseOption(untracked(this.chartRace)), { notMerge: true });
    });

    // Advance the lines as the replay progresses.
    effect(() => {
      const chart = this.chart();
      if (!chart) return;
      const k = this.chartRace();
      const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

      chart.setOption({
        animation: !reduceMotion,
        animationDurationUpdate: this.playing() ? COUNT_MS : 300,
        animationEasingUpdate: 'linear',
        series: this.series().map((s) => ({ id: s.name, data: pointsUpTo(s, k) })),
      });
    });

    this.destroyRef.onDestroy(() => this.pause());
  }

  private destroyRef = inject(DestroyRef);

  /** Axes and series styling; fixed for the whole season so nothing rescales during playback. */
  private baseOption(k: number): echarts.EChartsCoreOption {
    const races = this.races();
    const series = this.series();
    const max = Math.max(10, ...series.map((s) => s.cumulative[s.cumulative.length - 1]));
    const axisText = { color: '#6b7280', fontSize: 11 };

    return {
      grid: { left: PLOT_LEFT, right: PLOT_RIGHT, top: 16, bottom: 28 },
      xAxis: {
        type: 'value',
        min: 0,
        max: races.length,
        interval: 1,
        splitLine: { show: false },
        axisLabel: { ...axisText, formatter: (i: number) => (i === 0 ? '' : `${i}`) },
        axisLine: { lineStyle: { color: '#d1d5db' } },
        axisTick: { show: false },
      },
      yAxis: {
        type: 'value',
        max: Math.ceil(max / 20) * 20,
        axisLabel: axisText,
        splitLine: { lineStyle: { color: '#e5e7eb' } },
      },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'line', lineStyle: { color: '#9ca3af', type: 'dashed' } },
        formatter: (params: TooltipParam[]) => {
          // Season start is all zeros; nothing worth a tooltip.
          const i = params[0]?.value[0];
          if (!i) return '';
          const title = `Race ${i} · ${races[i - 1].race}`;
          // Unplayed races sit stacked on the line head (see pointsUpTo): one row per player.
          const perPlayer = [...new Map(params.map((p) => [p.seriesName, p])).values()];
          const rows = perPlayer
            .sort((a, b) => b.value[1] - a.value[1])
            .map(
              (p) =>
                `<div style="display:flex;justify-content:space-between;gap:16px">` +
                `<span><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${p.color};margin-right:6px"></span>${p.seriesName}</span>` +
                `<b>${p.value[1]}</b></div>`,
            )
            .join('');
          return `<div style="font-weight:600;margin-bottom:4px">${title}</div>${rows}`;
        },
      },
      labelLayout: { moveOverlap: 'shiftY' },
      series: series.map((s) => ({
        id: s.name,
        name: s.name,
        type: 'line',
        data: pointsUpTo(s, k),
        color: s.colour,
        showSymbol: false,
        lineStyle: { width: 2, type: s.dashed ? 'dashed' : 'solid' },
        emphasis: { focus: 'series' },
        endLabel: {
          show: true,
          color: '#374151',
          fontSize: 11,
          formatter: (p: { seriesName: string; value: Point }) => `${p.seriesName}  ${p.value[1]}`,
        },
      })),
    };
  }

  valueAt(s: Series, t: number) {
    const i = Math.floor(t);
    const a = s.cumulative[Math.min(i, s.cumulative.length - 1)];
    const b = s.cumulative[Math.min(i + 1, s.cumulative.length - 1)];
    return a + (b - a) * (t - i);
  }

  togglePlay() {
    if (this.playing()) {
      this.pause();
      return;
    }
    this.celebrating.set(false);
    if (this.t() >= this.raceCount()) this.progress.set(0);

    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.progress.set(this.raceCount());
      return;
    }

    this.playing.set(true);
    const t = this.t();
    this.playRace(Math.floor(t), t - Math.floor(t));
  }

  /** Counts race `from` → `from + 1` (resuming at `fraction`), lets the standings settle, then moves on. */
  private playRace(from: number, fraction = 0) {
    const start = performance.now() - fraction * COUNT_MS;
    const frame = (now: number) => {
      const f = Math.min(1, (now - start) / COUNT_MS);
      this.progress.set(from + f);
      if (f < 1) {
        this.rafId = requestAnimationFrame(frame);
        return;
      }
      if (from + 1 >= this.raceCount()) {
        this.playing.set(false);
        if (this.seasonFinished()) this.timeoutId = setTimeout(() => this.celebrate(), SHUFFLE_MS);
        return;
      }
      this.timeoutId = setTimeout(() => this.playRace(from + 1), SHUFFLE_MS + REST_MS);
    };
    this.rafId = requestAnimationFrame(frame);
  }

  private celebrate() {
    this.celebrating.set(true);
    const burst = { particleCount: 90, spread: 70, startVelocity: 45, colors: SERIES_COLOURS, disableForReducedMotion: true };
    confetti({ ...burst, angle: 60, origin: { x: 0, y: 0.7 } });
    confetti({ ...burst, angle: 120, origin: { x: 1, y: 0.7 } });
  }

  placeBackground(place: number) {
    switch (place) {
      case 1:
        return 'bg-linear-to-r from-yellow-100 to-orange-100 shadow-md';
      case 2:
        return 'bg-linear-to-r from-yellow-50 to-orange-100 shadow-md';
      case 3:
        return 'bg-linear-to-r from-yellow-50 to-orange-50 shadow-md';
      default:
        return 'bg-gray-50';
    }
  }

  pause() {
    cancelAnimationFrame(this.rafId);
    clearTimeout(this.timeoutId);
    this.playing.set(false);
    this.celebrating.set(false);
  }

  restart() {
    this.pause();
    this.progress.set(0);
  }

  scrub(value: string) {
    this.pause();
    this.progress.set(+value);
  }
}
