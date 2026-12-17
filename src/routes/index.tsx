import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import {
  Camera,
  Clock3,
  MoreVertical,
  Pencil,
  Plus,
  Search,
  Send,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AuditBadge } from "@/components/AuditBadge";
import { ModuleList } from "@/components/ModuleList";
import { TestLogDialog } from "@/components/TestLogDialog";
import { missingDimensions } from "@/lib/layout-checklist";
import { ProjectTile } from "@/components/icons/FurnitureIcons";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  createMeasurementProject,
  knownProjects,
  loadProjects,
  saveProjects,
  type MeasurementProject,
  type MeasurementMode,
} from "@/lib/measurements";
import { plural } from "@/lib/project-icon";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Twoje Pomiary — Meble na wymiar" },
      {
        name: "description",
        content: "Zarządzaj pomiarami pomieszczeń dla stolarzy i projektantów mebli na wymiar.",
      },
      { property: "og:title", content: "Twoje Pomiary — Meble na wymiar" },
      {
        property: "og:description",
        content: "Zarządzaj pomiarami pomieszczeń dla stolarzy i projektantów mebli na wymiar.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: DashboardPage,
});

function DashboardPage() {
  const navigate = useNavigate();
  const router = useRouter();
  // null: zapis z przeglądarki jeszcze nie odczytany (pierwsze wejście) — lista jest wtedy pusta,
  // bez komunikatu "brak projektów".
  const [stored, setProjects] = useState<MeasurementProject[] | null>(() => knownProjects());
  const projects = stored ?? [];
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<MeasurementProject | null>(null);
  const [editName, setEditName] = useState("");
  const [editAddress, setEditAddress] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newAddress, setNewAddress] = useState("");
  const [newMode, setNewMode] = useState<MeasurementMode>("room");
  const [logOpen, setLogOpen] = useState(false);

  useEffect(() => {
    setProjects(loadProjects());
  }, []);

  // Kod ekranu pomiaru pobieramy po pokazaniu listy, żeby pierwsze dotknięcie nie czekało na sieć.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void router
        .preloadRoute({ to: "/wyniki/$projectId", params: { projectId: "-" } })
        .catch(() => {});
    }, 800);
    return () => window.clearTimeout(timer);
  }, [router]);

  // Bez polskich znaków i wielkości liter: "zoliborz" znajduje "Żoliborz".
  const simplify = (text: string) =>
    text
      .toLocaleLowerCase("pl")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/ł/g, "l");
  const needle = simplify(query.trim());
  const filtered = projects.filter(
    (project) => !needle || simplify(`${project.title} ${project.address}`).includes(needle),
  );

  const handleDelete = (id: string, title: string) => {
    const next = projects.filter((project) => project.id !== id);
    if (!saveProjects(next)) {
      toast.error("Nie udało się usunąć projektu. Spróbuj ponownie.");
      return;
    }
    setProjects(next);
    toast.success(`Usunięto projekt „${title}”`);
  };

  const openEditModal = (project: MeasurementProject) => {
    setEditing(project);
    setEditName(project.title);
    setEditAddress(project.address);
  };

  const handleSaveEdit = () => {
    if (!editing) return;
    const title = editName.trim();
    const address = editAddress.trim();
    if (!title) {
      toast.error("Podaj nazwę projektu");
      return;
    }
    const next = projects.map((project) =>
      project.id === editing.id
        ? {
            ...project,
            title,
            address: address || project.address,
            lastEdited: "Ostatnia edycja: przed chwilą",
          }
        : project,
    );
    if (!saveProjects(next)) {
      toast.error("Nie udało się zapisać zmian projektu.");
      return;
    }
    setProjects(next);
    setEditing(null);
    toast.success("Zapisano zmiany projektu");
  };

  const openNewMeasurement = () => {
    setNewName("");
    setNewAddress("");
    setNewMode("room");
    setNewOpen(true);
  };

  const handleCreateProject = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = newName.trim();
    const address = newAddress.trim();
    if (!title || !address) {
      toast.error("Uzupełnij nazwę projektu i adres");
      return;
    }

    const fresh = createMeasurementProject(
      title,
      address,
      `pomiar-${crypto.randomUUID()}`,
      newMode,
    );
    const next = [fresh, ...projects];
    if (!saveProjects(next)) {
      toast.error("Nie udało się zapisać nowego projektu.");
      return;
    }
    setProjects(next);
    setNewOpen(false);
    navigate({ to: "/pomiar/$projectId", params: { projectId: fresh.id } });
  };

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="app-header flex items-end justify-between gap-3 px-4 pb-3">
        <div className="min-w-0">
          <p className="text-[12px] font-bold tracking-[0.18em] text-primary">
            STOLARZ AI · WARSZTAT
          </p>
          <h1 className="truncate text-[30px] font-extrabold leading-tight tracking-tight text-foreground">
            Twoje Pomiary
          </h1>
          <p className="text-[15px] font-medium tabular-nums text-muted-foreground">
            {plural(projects.length, "aktywne zlecenie", "aktywne zlecenia", "aktywnych zleceń")}
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Profil i ustawienia"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 border-input bg-card text-foreground shadow-xs transition hover:border-primary hover:text-primary"
            >
              <UserRound className="h-5 w-5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>Stolarz AI · Warsztat</DropdownMenuLabel>
            <p className="px-2 pb-2 text-xs text-muted-foreground">
              Pomiary są zapisane w tej przeglądarce. Konto i ustawienia nie są jeszcze dostępne.
            </p>
            <DropdownMenuItem onSelect={() => setLogOpen(true)}>
              <Send className="mr-2 h-4 w-4" />
              Wyślij dziennik testu
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      <main className="flex-1 space-y-3 px-4 pb-6 pt-4">
        <div className="flex items-center gap-2.5 rounded-2xl border-2 border-border bg-search-bg px-3.5 py-3.5 transition focus-within:border-primary/40 focus-within:bg-card focus-within:shadow-[0_6px_20px_-8px_rgb(234_88_12/0.35)]">
          <Search className="h-4.5 w-4.5 shrink-0 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Szukaj po nazwie lub adresie"
            aria-label="Szukaj projektu"
            className="w-full bg-transparent text-[16px] text-foreground placeholder:text-muted-foreground focus:outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              aria-label="Wyczyść wyszukiwanie"
              onClick={() => setQuery("")}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {stored === null ? null : filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card p-6 text-center">
            <p className="text-sm font-semibold text-foreground">
              {projects.length ? "Brak pasujących projektów" : "Nie masz jeszcze pomiarów"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {projects.length
                ? "Zmień frazę wyszukiwania lub rozpocznij nowy pomiar poniżej."
                : "Rozpocznij pierwszy pomiar przyciskiem poniżej."}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map((project) => {
              const open = () =>
                navigate({ to: "/wyniki/$projectId", params: { projectId: project.id } });
              return (
                <article
                  key={project.id}
                  onClick={open}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      open();
                    }
                  }}
                  className="cursor-pointer rounded-2xl border-2 border-border bg-card p-3.5 shadow-[0_1px_2px_rgb(15_23_42/0.1),0_10px_24px_-18px_rgb(15_23_42/0.5)] transition hover:-translate-y-px hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-primary active:scale-[0.99]"
                >
                  <div className="flex items-start gap-3">
                    <ProjectTile title={project.title} measurements={project.measurements} />
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate text-[19px] font-extrabold leading-snug tracking-tight text-foreground">
                        {project.title}
                      </h2>
                      {project.address && (
                        <p className="mt-0.5 truncate text-[15px] text-muted-foreground">
                          {project.address}
                        </p>
                      )}
                    </div>

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          aria-label={`Opcje dla ${project.title}`}
                          onClick={(event) => event.stopPropagation()}
                          onKeyDown={(event) => event.stopPropagation()}
                          className="-mr-1.5 -mt-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          <MoreVertical className="h-4.5 w-4.5" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" onClick={(event) => event.stopPropagation()}>
                        <DropdownMenuItem onClick={() => openEditModal(project)}>
                          <Pencil className="mr-2 h-4 w-4" />
                          Edytuj projekt
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onClick={() => handleDelete(project.id, project.title)}
                        >
                          <Trash2 className="mr-2 h-4 w-4" />
                          Usuń projekt
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 border-t-2 border-border pt-2.5">
                    <div className="flex min-w-0 items-center gap-2 text-[15px] font-medium text-muted-foreground">
                      {project.lastEdited && (
                        <span className="inline-flex min-w-0 items-center gap-1">
                          <Clock3 className="h-4 w-4 shrink-0" />
                          <span className="truncate">
                            {project.lastEdited.replace(/^Ostatnia edycja:\s*/, "")}
                          </span>
                        </span>
                      )}
                      {project.photos.length > 0 && (
                        <span className="inline-flex shrink-0 items-center gap-1 tabular-nums">
                          <Camera className="h-4 w-4" />
                          {project.photos.length}
                        </span>
                      )}
                    </div>
                    <AuditBadge
                      warnings={project.redFlags}
                      hasMeasurements={project.measurements.length > 0}
                      toMeasure={missingDimensions(project).length}
                    />
                  </div>
                  <ModuleList
                    project={project}
                    onOpen={(modul) =>
                      navigate({
                        to: "/wyniki/$projectId",
                        params: { projectId: project.id },
                        search: { modul },
                      })
                    }
                  />
                </article>
              );
            })}
          </div>
        )}
      </main>

      <footer className="app-footer">
        <Button
          type="button"
          onClick={openNewMeasurement}
          className="h-15 w-full rounded-[20px] bg-primary text-[18px] font-extrabold tracking-wide text-primary-foreground shadow-[0_10px_22px_-10px_rgb(234_88_12/0.8)] hover:bg-primary/90 [&_svg]:size-6"
        >
          <Plus className="mr-1" />
          NOWY POMIAR
        </Button>
      </footer>

      <TestLogDialog open={logOpen} onOpenChange={setLogOpen} />

      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="max-w-[380px] rounded-2xl">
          <form onSubmit={handleCreateProject}>
            <DialogHeader>
              <DialogTitle className="text-base font-bold">Nowy pomiar</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 py-4">
              <fieldset className="space-y-2">
                <legend className="text-xs font-semibold text-muted-foreground">
                  Rodzaj pomiaru
                </legend>
                {(
                  [
                    { value: "room", label: "Pomiar pomieszczenia" },
                    { value: "furniture", label: "Rozpis samych mebli" },
                  ] as const
                ).map((mode) => (
                  <label
                    key={mode.value}
                    className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-3 text-sm font-medium ${newMode === mode.value ? "border-primary bg-primary/5 text-foreground" : "border-border text-muted-foreground"}`}
                  >
                    <input
                      type="radio"
                      name="measurement-mode"
                      value={mode.value}
                      checked={newMode === mode.value}
                      onChange={() => setNewMode(mode.value)}
                      className="h-4 w-4 accent-primary"
                    />
                    {mode.label}
                  </label>
                ))}
              </fieldset>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground" htmlFor="new-name">
                  Nazwa projektu
                </label>
                <Input
                  id="new-name"
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                  placeholder="np. Kuchnia Żoliborz"
                  autoFocus
                />
              </div>
              <div className="space-y-1.5">
                <label
                  className="text-xs font-semibold text-muted-foreground"
                  htmlFor="new-address"
                >
                  Adres
                </label>
                <Input
                  id="new-address"
                  value={newAddress}
                  onChange={(event) => setNewAddress(event.target.value)}
                  placeholder="ul. Krasińskiego 10"
                />
              </div>
            </div>
            <DialogFooter className="flex-row gap-2">
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                onClick={() => setNewOpen(false)}
              >
                Anuluj
              </Button>
              <Button type="submit" className="flex-1 bg-primary text-primary-foreground">
                Utwórz pomiar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-w-[380px] rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Edytuj projekt</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground" htmlFor="edit-name">
                Nazwa projektu
              </label>
              <Input
                id="edit-name"
                value={editName}
                onChange={(event) => setEditName(event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground" htmlFor="edit-addr">
                Adres
              </label>
              <Input
                id="edit-addr"
                value={editAddress}
                onChange={(event) => setEditAddress(event.target.value)}
              />
            </div>
          </div>
          <DialogFooter className="flex-row gap-2">
            <Button variant="outline" className="flex-1" onClick={() => setEditing(null)}>
              Anuluj
            </Button>
            <Button className="flex-1 bg-primary text-primary-foreground" onClick={handleSaveEdit}>
              Zapisz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
