/**
 * Stałe konstrukcyjne warsztatu — jedno miejsce dla rysunku 2D, 3D, izometrii, trasowania i audytu.
 *
 * Przyjęta konwencja:
 * - korpus stoi na osobnym cokole lub nóżkach: boki zaczynają się nad cokołem,
 * - listwa cokołowa jest cofnięta od lica korpusu,
 * - plecy to HDF nabijany na tył korpusu (mieści się w podanej głębokości),
 * - podana głębokość to sam korpus, bez nakładanego frontu,
 * - szerokości sekcji są w świetle (między bokami / przegrodami),
 * - blat mają tylko dolne szafki kuchenne; pozostałe meble kończą się wieńcem z płyty.
 */
export const BOARD_MM = 18;
export const BACK_MM = 3;
export const FRONT_MM = 18;
export const COUNTERTOP_MM = 38;
/** Wysunięcie blatu przed lico frontów. */
export const COUNTERTOP_OVERHANG_MM = 20;
export const PLINTH_SETBACK_MM = 50;
/** Biurko: wysokość blendy tylnej (trawersu) pod blatem, która usztywnia boki. */
export const DESK_RAIL_MM = 300;
/** Biurko: szuflada podwieszona pod blatem — wysokość czoła i szerokość, gdy ich nie podano. */
export const DESK_DRAWER_MM = 140;
export const DESK_DRAWER_WIDTH_MM = 450;
/** Odstęp szafek wiszących nad blatem. */
export const UPPER_GAP_MM = 540;
/** Domyślny spód szafki wiszącej od podłogi (ok. 540 mm nad blatem 858 mm). */
export const UPPER_DEFAULT_BOTTOM_MM = 1400;
export const ROD_DIAMETER_MM = 25;
/** Miejsce nad osią drążka na haczyk wieszaka — pod skosem drążek kończy się tam, gdzie go brak. */
export const ROD_HANGER_CLEARANCE_MM = 50;
/** Spód półki nad drążkiem względem jego osi (min. 60 mm — miejsce na wieszak). */
export const SHELF_ABOVE_ROD_MM = 70;
/** Góra półki pod drążkiem względem jego osi. */
export const SHELF_BELOW_ROD_MM = 60;
/** Najkrótsza półka lub drążek pod skosem, który ma jeszcze sens. */
export const MIN_SLOPE_PIECE_MM = 100;
/** Najniższa sensowna wysokość sekcji z drążkiem (krótkie ubrania). */
export const MIN_HANGING_MM = 950;
export const DEFAULT_DRAWER_MM = 200;
export const DEFAULT_SHELF_SPACING_MM = 300;
/** Najwęższa sekcja, którą da się sensownie wykonać i wyposażyć. */
export const MIN_SECTION_MM = 100;
/** Głębsza szafka kuchenna lub wisząca to prawie na pewno pomyłka jednostek. */
export const MAX_CABINET_DEPTH_MM = 1200;
