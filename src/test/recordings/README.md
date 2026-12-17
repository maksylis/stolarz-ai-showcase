# Nagrania do odtworzenia

Każdy plik `*.json` w tym katalogu to jeden wpis z dziennika odpowiedzi modeli, który aplikacja
prowadzi w trybie deweloperskim (`npm run dev`). Eksport z konsoli przeglądarki (F12):

```js
copy(localStorage.getItem("stolarz_voice_log_v1"))
```

Z wklejonej tablicy wybierz wpis (ostatni = najnowsze nagranie), zapisz go tutaj jako
`<nazwa>.json` i dopisz opcjonalnie `title` oraz `expect` (`widths`, `labels`, `flags`,
`noFlags`, `todo`, `noTodo`, `installations`, `openings`), jak w `src/test/recordings.test.tsx`. Test przepuszcza wpis przez `resolveRecording`,
tę samą funkcję co ekran nagrania.
