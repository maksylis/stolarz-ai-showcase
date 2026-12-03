import { useThree } from "@react-three/fiber";
import { useEffect } from "react";

/**
 * Po odmontowaniu sceny zwalnia programy i bufory WebGL od razu (Canvas sam traci kontekst
 * z opóźnieniem). Safari na iPhonie ubija kartę przy braku pamięci — np. w trakcie nagrywania.
 */
export function ReleaseGl() {
  const gl = useThree((state) => state.gl);
  useEffect(
    () => () => {
      gl.renderLists.dispose();
      gl.dispose();
    },
    [gl],
  );
  return null;
}
