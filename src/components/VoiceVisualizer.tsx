import { useEffect, useRef } from "react";
import { getAudioContext } from "@/lib/audio";
import { createLevelSmoother, drawWave, levelFromRms, VOICE_REACH } from "@/lib/wave";

interface VoiceVisualizerProps {
  /** Strumień trwającego nagrania; null = spoczynek. */
  stream: MediaStream | null;
  /** Wygładzony poziom głosu 0–1 w każdej klatce (np. dla pierścieni wokół mikrofonu). */
  onLevel?: (level: number) => void;
  /** Wysokość wizualizacji wynika z klas kontenera. */
  className?: string;
}

export function VoiceVisualizer({ stream, onLevel, className }: VoiceVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(stream);
  const onLevelRef = useRef(onLevel);

  useEffect(() => {
    streamRef.current = stream;
    onLevelRef.current = onLevel;
  }, [stream, onLevel]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = 0;
    // Przypisanie rozmiaru czyści płótno, więc robimy to tylko przy faktycznej zmianie,
    // tuż przed rysowaniem klatki (bez mignięć, gdy Safari chowa pasek adresu).
    const syncSize = () => {
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextWidth = canvas.clientWidth || 380;
      const nextHeight = canvas.clientHeight || 140;
      if (nextWidth === width && nextHeight === height && nextDpr === dpr) return;
      [width, height, dpr] = [nextWidth, nextHeight, nextDpr];
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    };
    let sizeChanged = true;
    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            sizeChanged = true;
          })
        : null;
    resizeObserver?.observe(canvas);
    // Diagnostyka na telefonie: adres z "?diag" pokazuje liczbę klatek i rozmiar płótna.
    const diagnostics = window.location.search.includes("diag");
    let fps = 60;

    let analyser: AnalyserNode | null = null;
    let sourceNode: MediaStreamAudioSourceNode | null = null;
    let samples: Uint8Array<ArrayBuffer> | null = null;
    let connectedStream: MediaStream | null = null;

    // Strumień należy do rejestratora (drugi getUserMedia potrafi wyciszyć nagranie na iOS),
    // a AudioContext jest wspólny i odblokowany kliknięciem — tu tylko analizujemy.
    const disconnectAudio = () => {
      connectedStream = null;
      sourceNode?.disconnect();
      sourceNode = null;
      analyser = null;
      samples = null;
    };
    const connectAudio = (source: MediaStream) => {
      disconnectAudio();
      connectedStream = source;
      try {
        const audio = getAudioContext();
        if (!audio) return;
        analyser = audio.createAnalyser();
        analyser.fftSize = 1024;
        sourceNode = audio.createMediaStreamSource(source);
        sourceNode.connect(analyser);
        samples = new Uint8Array(new ArrayBuffer(analyser.fftSize));
      } catch {
        analyser = null;
      }
    };

    const smooth = createLevelSmoother();
    let phase = 0;
    let lastFrameMs = performance.now();
    let rafId = 0;

    const render = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
      fps += (1 / dt - fps) * 0.05;
      lastFrameMs = nowMs;
      if (sizeChanged) {
        sizeChanged = false;
        syncSize();
      }
      const activeStream = streamRef.current;
      if (activeStream !== connectedStream) {
        if (activeStream) connectAudio(activeStream);
        else disconnectAudio();
      }

      const time = nowMs / 1000;
      let target = 0;
      if (activeStream && analyser && samples) {
        analyser.getByteTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) sum += ((sample - 128) / 128) ** 2;
        target = levelFromRms(Math.sqrt(sum / samples.length));
      } else if (activeStream) {
        // Bez analizatora: umowne pulsowanie, żeby było widać nagrywanie.
        target = 0.35 + 0.25 * Math.sin(time * 6.5) * Math.sin(time * 2.3);
      }
      const level = smooth(target, dt);
      onLevelRef.current?.(level);
      phase += dt * (1 + level * 0.8);

      // Spoczynek: widoczny "oddech"; głos płynnie rozciąga falę.
      const idle = Math.min(height / 2 - 6, 26 + 5 * Math.sin(time * 1.1));
      const amplitude = idle + level * VOICE_REACH * Math.max(0, height / 2 - 4 - idle);
      drawWave(ctx, width, height, amplitude, phase, level);
      if (diagnostics) {
        ctx.fillStyle = "#334155";
        ctx.font = "11px monospace";
        ctx.fillText(`${Math.round(fps)} fps · ${dpr}x · ${width}×${height}`, 6, 12);
      }

      rafId = window.requestAnimationFrame(render);
    };
    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      disconnectAudio();
    };
  }, []);

  return (
    <div className={className ?? "h-[140px] w-full"} aria-hidden="true">
      <canvas
        ref={canvasRef}
        // Wstęgi gasną przy brzegach ekranu.
        className="block h-full w-full [-webkit-mask-image:linear-gradient(90deg,transparent,#000_16%,#000_84%,transparent)] [mask-image:linear-gradient(90deg,transparent,#000_16%,#000_84%,transparent)]"
      />
    </div>
  );
}
