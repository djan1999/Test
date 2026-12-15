import { useEffect, useState } from "react";

// The 32" kitchen panel at its real 1920×1080 (Android density 1). The kitchen
// surfaces were tuned while the panel ran at density 1.5 — a 1280×720 viewport —
// and at 1080p the same px sizes come out at two thirds of that, so the board
// and its header switch to wall-sized type above these floors. A 1280×720
// panel, tablets and ordinary laptop windows stay below them.
export const WALL_MIN_W = 1800;
export const WALL_MIN_H = 1000;

const isWall = () => typeof window !== "undefined"
  && window.innerWidth >= WALL_MIN_W && window.innerHeight >= WALL_MIN_H;

export function useIsWallPanel() {
  const [wall, setWall] = useState(isWall);
  useEffect(() => {
    const on = () => setWall(isWall());
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return wall;
}
