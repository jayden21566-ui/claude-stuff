"use client";

import { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  createChart,
  LineSeries,
  type IChartApi,
  type UTCTimestamp,
} from "lightweight-charts";
import { ema, vwap as vwapOf } from "@/lib/indicators";
import type { Candle, CandleInterval } from "@/lib/types";

const INTERVALS: CandleInterval[] = ["1m", "5m", "15m", "1d"];

/**
 * TradingView-style candlestick chart with VWAP and EMA overlays.
 * Colors come from the validated dark-theme tokens; a legend names each
 * overlay so identity never rides on color alone.
 */
export function PriceChart({ symbol }: { symbol: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const [interval, setIntervalValue] = useState<CandleInterval>("1m");
  const [empty, setEmpty] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const css = getComputedStyle(document.documentElement);
    const token = (name: string) => css.getPropertyValue(name).trim();

    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: token("--muted") || "#898781",
        fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif",
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: token("--grid") || "#2c2c2a" },
        horzLines: { color: token("--grid") || "#2c2c2a" },
      },
      timeScale: { timeVisible: true, secondsVisible: false, borderColor: token("--grid") },
      rightPriceScale: { borderColor: token("--grid") },
      crosshair: { mode: 0 },
    });
    chartRef.current = chart;

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: token("--up") || "#0ca30c",
      downColor: token("--down") || "#d03b3b",
      borderVisible: false,
      wickUpColor: token("--up") || "#0ca30c",
      wickDownColor: token("--down") || "#d03b3b",
    });
    const vwapSeries = chart.addSeries(LineSeries, {
      color: token("--series-2") || "#c98500",
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });
    const ema9Series = chart.addSeries(LineSeries, {
      color: token("--accent") || "#3987e5",
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });
    const ema20Series = chart.addSeries(LineSeries, {
      color: token("--series-3") || "#9085e9",
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });

    let cancelled = false;

    const load = async () => {
      const res = await fetch(`/api/candles/${symbol}?interval=${interval}&limit=390`).catch(() => null);
      if (!res?.ok || cancelled) return;
      const candles = (await res.json()) as Candle[];
      if (cancelled) return;
      setEmpty(candles.length === 0);
      if (candles.length === 0) return;

      const toTime = (ms: number) => Math.floor(ms / 1000) as UTCTimestamp;
      candleSeries.setData(
        candles.map((c) => ({
          time: toTime(c.time),
          open: c.open, high: c.high, low: c.low, close: c.close,
        }))
      );
      const closes = candles.map((c) => c.close);
      const e9 = ema(closes, 9);
      const e20 = ema(closes, 20);
      ema9Series.setData(candles.map((c, i) => ({ time: toTime(c.time), value: e9[i] })));
      ema20Series.setData(candles.map((c, i) => ({ time: toTime(c.time), value: e20[i] })));
      // Session VWAP: cumulative from the first visible bar (intraday only).
      if (interval !== "1d") {
        const points = candles.map((c, i) => ({
          time: toTime(c.time),
          value: vwapOf(candles.slice(0, i + 1)),
        }));
        vwapSeries.setData(points);
      } else {
        vwapSeries.setData([]);
      }
      chart.timeScale().fitContent();
    };

    void load();
    const refresh = setInterval(load, 15_000);

    return () => {
      cancelled = true;
      clearInterval(refresh);
      chart.remove();
      chartRef.current = null;
    };
  }, [symbol, interval]);

  return (
    <section className="card flex flex-col p-4" aria-label={`${symbol} price chart`}>
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <h2 className="text-sm font-semibold">{symbol}</h2>
        <div className="flex gap-1" role="tablist" aria-label="Candle interval">
          {INTERVALS.map((iv) => (
            <button
              key={iv}
              role="tab"
              aria-selected={interval === iv}
              onClick={() => setIntervalValue(iv)}
              className={`rounded px-2 py-0.5 text-xs ${
                interval === iv
                  ? "bg-[var(--accent)] font-semibold text-white"
                  : "bg-[var(--surface-2)] text-[var(--ink-2)] hover:text-[var(--ink)]"
              }`}
            >
              {iv}
            </button>
          ))}
        </div>
        <div className="ml-auto flex gap-3 text-[11px] text-[var(--ink-2)]">
          <span><span className="mr-1 inline-block h-0.5 w-3 align-middle" style={{ background: "var(--series-2)" }} />VWAP</span>
          <span><span className="mr-1 inline-block h-0.5 w-3 align-middle" style={{ background: "var(--accent)" }} />EMA 9</span>
          <span><span className="mr-1 inline-block h-0.5 w-3 align-middle" style={{ background: "var(--series-3)" }} />EMA 20</span>
        </div>
      </div>
      <div ref={containerRef} className="h-[360px] w-full" />
      {empty && (
        <p className="mt-2 text-xs text-[var(--muted)]">
          No candle data available for {symbol} on this interval.
        </p>
      )}
    </section>
  );
}
