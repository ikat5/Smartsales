import { Instrument_Serif } from "next/font/google";

// Loaded only on the marketing pages (/ and /signin) so app routes do not fetch it.
export const instrument = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: "italic",
  variable: "--font-instrument",
  display: "swap",
});
