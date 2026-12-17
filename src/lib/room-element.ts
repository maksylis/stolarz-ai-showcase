/** Nazwa konkretnego mebla lub sprzętu — taki zostaje, nawet gdy wymiar przypadkiem równa się ścianie. */
export const NAMED_FURNITURE =
  /szafk|szaf[aey]\b|s[łl]up|komod|rega[łl]|witryn|zmywar|zlew|biurk|kontener|st[óo][łl]|wysp|korpus|modu[łl]|zabudow|p[łl]yt|piekarn|lod[óo]wk|kuchenk/iu;

/** Okno, drzwi, parapet, instalacje — miejsce w układzie, nie w tabeli mebli. */
export const ROOM_ELEMENT =
  /okn[oaie]|drzwi|parapet|gniazd|w[łl][ąa]cznik|grzejnik|kaloryf|\brur|\bpion|krat|wylot|przy[łl][ąa]cz|odp[łl]yw|kanaliz|[śs]cian|zaw[óo]r|(?<!\p{L})gaz|(?<!\p{L})wod[aęy]|wentyl|przew[óo]d/iu;

/** Element pomieszczenia (instalacja, otwór), a nie mebel: nie tworzy szafki. */
export const isRoomElement = (label: string): boolean =>
  !NAMED_FURNITURE.test(label) && ROOM_ELEMENT.test(label);
