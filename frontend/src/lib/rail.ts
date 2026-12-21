export const RAIL_KEY = "salesgate-rail";
export const parseRail = (v: string | null): boolean => v === "collapsed";
export const railValue = (collapsed: boolean): "collapsed" | "open" => (collapsed ? "collapsed" : "open");
