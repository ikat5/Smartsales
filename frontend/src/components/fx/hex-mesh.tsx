"use client";

import { useMemo } from "react";
import { meshCells, project, SYLHET_BBOX } from "@/lib/mesh";

export function HexMesh() {
  const polygons = useMemo(
    () => meshCells(SYLHET_BBOX, 6).map((ring) => project(ring, SYLHET_BBOX, 1000, 800)),
    [],
  );

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-[55%] [mask-image:linear-gradient(to_top,#000_40%,transparent)]"
      style={{ transform: "perspective(900px) rotateX(58deg)", transformOrigin: "50% 100%" }} // slop-ok: a static mesh in perspective, not a hover tilt
    >
      <svg
        viewBox="0 0 1000 800"
        preserveAspectRatio="xMidYMax slice"
        className="h-full w-full"
        aria-hidden="true"
      >
        {polygons.map((points, i) => (
          <polygon
            key={i}
            points={points}
            fill="none"
            stroke="var(--sg-ink)"
            strokeOpacity={0.14}
            strokeWidth={0.8}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
    </div>
  );
}
