import { Camera, FileImage, Images, ScanText, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { getRoomLayout } from "@/lib/layout";
import type { MeasurementProject } from "@/lib/measurements";
import {
  addPhotos,
  compressImage,
  photoCaption,
  photoTags,
  removePhoto,
  updatePhoto,
} from "@/lib/photos";

/**
 * Zdjęcia z pomiaru: aparat albo galeria, potem dokumentacja (siatka z podpisami) albo odczyt
 * wymiarów ze szkicu przez model z obsługą obrazów.
 */
export function PhotoSection({
  project,
  onSave,
  onReadSketch,
}: {
  project: MeasurementProject;
  /** Zapis projektu; false, gdy się nie udał. */
  onSave: (project: MeasurementProject) => boolean;
  onReadSketch: (dataUrl: string) => void;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ name: string; dataUrl: string } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = project.photos.find((photo) => photo.id === openId) ?? null;
  const tags = photoTags(getRoomLayout(project)?.walls.map((wall) => wall.id) ?? []);

  const handleFiles = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    if (!files.length) return;
    setBusy(true);
    const ready: Array<{ name: string; dataUrl: string }> = [];
    for (const file of files) {
      try {
        ready.push({ name: file.name, dataUrl: await compressImage(file) });
      } catch (error) {
        toast.error(`${file.name}: ${error instanceof Error ? error.message : "błąd odczytu"}`);
      }
    }
    setBusy(false);
    if (ready.length === 1) setPending(ready[0]!);
    // Kilka zdjęć naraz trafia do dokumentacji (odczyt szkicu — po jednym).
    else if (ready.length && onSave(addPhotos(project, ready))) {
      toast.success(`Dodano zdjęcia: ${ready.length}`);
    }
  };

  return (
    <section className="px-3 pt-4" aria-label="Zdjęcia z pomiaru">
      <div className="rounded-2xl border border-border bg-card p-3 shadow-xs">
        <h2 className="text-[13px] font-extrabold text-foreground">
          Zdjęcia z pomiaru{project.photos.length ? ` (${project.photos.length})` : ""}
        </h2>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => camera.current?.click()}
            className="h-11 rounded-xl"
          >
            <Camera className="mr-1.5 h-4 w-4" />
            Zrób zdjęcie
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => gallery.current?.click()}
            className="h-11 rounded-xl"
          >
            <Images className="mr-1.5 h-4 w-4" />Z galerii
          </Button>
        </div>
        <input
          ref={camera}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          aria-label="Zrób zdjęcie aparatem"
          onChange={(event) => void handleFiles(event)}
        />
        <input
          ref={gallery}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          aria-label="Wybierz z galerii"
          onChange={(event) => void handleFiles(event)}
        />
        {busy && <p className="mt-2 text-xs text-muted-foreground">Przygotowuję zdjęcie…</p>}
        {project.photos.length > 0 && (
          <ul className="mt-3 grid grid-cols-3 gap-2" aria-label="Dokumentacja zdjęciowa">
            {project.photos.map((photo) => (
              <li key={photo.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(photo.id)}
                  className="block w-full text-left"
                  aria-label={`Otwórz ${photoCaption(photo) || photo.name}`}
                >
                  <img
                    src={photo.dataUrl}
                    alt=""
                    className="aspect-square w-full rounded-lg border border-border object-cover"
                  />
                  {photoCaption(photo) && (
                    <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
                      {photoCaption(photo)}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {pending && (
        <Dialog open onOpenChange={(open) => !open && setPending(null)}>
          <DialogContent className="max-h-[92dvh] max-w-[360px] overflow-y-auto rounded-lg">
            <DialogHeader className="text-left">
              <DialogTitle>Co zrobić ze zdjęciem?</DialogTitle>
              <DialogDescription className="text-xs">{pending.name}</DialogDescription>
            </DialogHeader>
            <img
              src={pending.dataUrl}
              alt="Dodane zdjęcie"
              className="max-h-52 w-full rounded-md border border-border object-contain"
            />
            <div className="grid gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-12 justify-start"
                onClick={() => {
                  if (onSave(addPhotos(project, [pending]))) toast.success("Zapisano zdjęcie");
                  setPending(null);
                }}
              >
                <FileImage className="mr-2 h-4 w-4" />
                Zapisz jako dokumentację
              </Button>
              <Button
                type="button"
                className="h-12 justify-start"
                onClick={() => {
                  onReadSketch(pending.dataUrl);
                  setPending(null);
                }}
              >
                <ScanText className="mr-2 h-4 w-4" />
                Odczytaj wymiary ze szkicu (AI)
              </Button>
              <p data-sketch-hint className="text-[11px] leading-snug text-muted-foreground">
                Odczyt działa dobrze na rysunkach technicznych z opisanymi wymiarami. Odręczny szkic
                z budowy zapisz jako dokumentację, a wymiary podyktuj.
              </p>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {opened && (
        <Dialog open onOpenChange={(open) => !open && setOpenId(null)}>
          <DialogContent className="max-h-[96dvh] w-[calc(100%-1rem)] max-w-[480px] overflow-y-auto rounded-lg p-3">
            <DialogHeader className="text-left">
              <DialogTitle className="text-sm">{photoCaption(opened) || opened.name}</DialogTitle>
              <DialogDescription className="sr-only">Podgląd zdjęcia</DialogDescription>
            </DialogHeader>
            <img
              src={opened.dataUrl}
              alt={photoCaption(opened) || opened.name}
              className="max-h-[60dvh] w-full rounded-md object-contain"
            />
            <PhotoDetails
              key={opened.id}
              tags={tags}
              tag={opened.tag ?? ""}
              caption={opened.caption ?? ""}
              onSave={(changes) => {
                if (onSave(updatePhoto(project, opened.id, changes)))
                  toast.success("Zapisano opis");
              }}
              onRemove={() => {
                if (!window.confirm("Usunąć to zdjęcie?")) return;
                if (onSave(removePhoto(project, opened.id))) {
                  setOpenId(null);
                  toast.success("Usunięto zdjęcie");
                }
              }}
            />
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}

function PhotoDetails({
  tags,
  tag: initialTag,
  caption: initialCaption,
  onSave,
  onRemove,
}: {
  tags: string[];
  tag: string;
  caption: string;
  onSave: (changes: { tag: string; caption: string }) => void;
  onRemove: () => void;
}) {
  const [tag, setTag] = useState(initialTag);
  const [caption, setCaption] = useState(initialCaption);
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ tag, caption });
      }}
    >
      <label className="block space-y-1 text-[11px] font-semibold text-muted-foreground">
        Gdzie
        <select
          value={tag}
          onChange={(event) => setTag(event.target.value)}
          className="h-10 w-full rounded-md border border-border bg-card px-2 text-base text-foreground"
        >
          <option value="">— bez etykiety —</option>
          {[...new Set([...tags, ...(initialTag ? [initialTag] : [])])].map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </label>
      <label className="block space-y-1 text-[11px] font-semibold text-muted-foreground">
        Podpis
        <Input
          value={caption}
          maxLength={200}
          placeholder="np. pion kanalizacyjny za zlewem"
          onChange={(event) => setCaption(event.target.value)}
          className="h-10 text-base"
        />
      </label>
      <DialogFooter className="flex-row gap-2">
        <Button
          type="button"
          variant="outline"
          className="h-10 text-destructive"
          onClick={onRemove}
        >
          <Trash2 className="mr-1 h-4 w-4" />
          Usuń
        </Button>
        <Button type="submit" className="h-10 flex-1">
          Zapisz opis
        </Button>
      </DialogFooter>
    </form>
  );
}
