import { useTheme, type Theme } from "./theme";

export type ChartTheme = {
  main: string; mainFill: string; second: string; band: string; bandOpacity: number; highlight: string;
  problem: string; grid: string; axis: string; crosshair: string; tooltipBg: string; tooltipBorder: string; text: string;
};

// Values from SALESGATE.md 5.5. The only place chart hex lives.
const LIGHT: ChartTheme = {
  main: "#0C193B", mainFill: "rgba(12,25,59,0.08)", second: "#80869A", band: "#BCC6E2", bandOpacity: 0.4,
  highlight: "#D81B60", problem: "#B91C1C", grid: "#E3E6EE", axis: "#4B5270", crosshair: "rgba(12,25,59,0.3)",
  tooltipBg: "#FFFFFF", tooltipBorder: "#E3E6EE", text: "#0C193B",
};
const DARK: ChartTheme = {
  main: "#F6F8FB", mainFill: "rgba(246,248,251,0.10)", second: "#7C86A6", band: "#31437A", bandOpacity: 0.6,
  highlight: "#FF3C88", problem: "#FF8A8A", grid: "#253458", axis: "#B5B6C1", crosshair: "rgba(246,248,251,0.3)",
  tooltipBg: "#1A274D", tooltipBorder: "#253458", text: "#F6F8FB",
};

export const chartTheme = (t: Theme): ChartTheme => (t === "dark" ? DARK : LIGHT);
export const useChartTheme = () => chartTheme(useTheme());
