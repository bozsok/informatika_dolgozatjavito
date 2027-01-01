# Pontozási megfeleltetési jegyzék (`rubricVersion: 2026.2` / `6/01`: `2026.3` / `5/01`: `2026.4` / `5/02–5/04`: `2026.6`)

Ez a dokumentum rögzíti a 16 dolgozat eredeti (`Source/`) tanári megoldókulcsai és a programban aktív, **érvényes** atomi pontozású rubrikái közötti eltéréseket, azok pedagógiai indoklását, valamint a nem automatizálható (kézzel ellenőrizendő) elemeket.

- **Érvényes pontozás**: Mind a 16 dolgozatnál az **aktív programbeli rubrika** az irányadó (`5/02–5/04`: `2026.6`, `5/01`: `2026.4`, `6/01`: `2026.3`, a többi 11 dolgozat: `2026.2`).
- **Érdemjegy-szabály**: Szigorú százalékos ponthatár (`90–100%` → 5, `75–89%` → 4, `55–74%` → 3, `30–54%` → 2, `0–29%` → 1), felfelé kerekített (`Math.ceil`) minimumpontokkal.
- **Verziókövetés**: Minden új értékelés és mentett munkamenet-rekord rögzíti a saját dolgozata aktuális `rubricVersion` mezőjét (`"2026.6"` az `5/02–5/04`-nél, `"2026.4"` az `5/01`-nél, `"2026.3"` a `6/01` Jegyzettömbnél, `"2026.2"` a többi 11 dolgozatnál); a verziózás előtt mentett régi rekordok `"legacy"` jelölést kapnak. Eltérő rubrikaverziók keveredésekor az osztályösszesítő figyelmeztet.

---

## Összefoglaló táblázat

| Dolgozat | Rubrika ID | Verzió | Eredeti kulcs | Érvényes | Eltérés | Státusz |
|---|---|---|---:|---:|---:|---|
| 5/01 Mappa- és fájlkezelés (témazáró) | `5_01_mappa_fajlkezeles` | `2026.4` | 30 p | **32 p** | +2 p | Jóváhagyott (aktív atomi rubrika érvényes) |
| 5/02 PowerPoint 1. gyakorlat | `5_02_ppt_gyakorlat_1` | `2026.6` | – | **23 p** | új | Jóváhagyott (aktív atomi rubrika érvényes) |
| 5/03 PowerPoint 2. gyakorlat | `5_03_ppt_gyakorlat_2` | `2026.6` | – | **46 p** | új | Jóváhagyott (aktív atomi rubrika érvényes) |
| 5/04 PowerPoint témazáró | `5_04_ppt_temazaro` | `2026.6` | 56 p | **62 p** | +6 p | Jóváhagyott (aktív atomi rubrika érvényes) |
| 6/01 Jegyzettömb | `6_01_jegyzettomb` | `2026.3` | 15 p | **17 p** | +2 p | Jóváhagyott (aktív rubrika érvényes) |
| 6/02 Betű- és bekezdésformázás | `6_02_betu_bekezdes` | `2026.2` | 55 p | **64 p** | +9 p | Jóváhagyott (aktív rubrika érvényes) |
| 6/03 Csillagászszakkör | `6_03_csillagasz` | `2026.2` | 27 p | **28 p** | +1 p | Jóváhagyott (aktív rubrika érvényes) |
| 6/04 Lúdas Patika | `6_04_ludas_patika` | `2026.2` | 57 p | **72 p** | +15 p | Jóváhagyott (aktív rubrika érvényes) |
| 7/01 Word ismétlés | `7_01_word_ismetles` | `2026.2` | 43 p | **46 p** | +3 p | Jóváhagyott (aktív rubrika érvényes) |
| 7/02 Táblázatok | `7_02_tablazatok` | `2026.2` | 44 p | **46 p** | +2 p | Jóváhagyott (aktív rubrika érvényes) |
| 7/03 Táblázatok, tabulátorok | `7_03_tablazat_tabulator` | `2026.2` | 48 p | **52 p** | +4 p | Jóváhagyott (aktív rubrika érvényes) |
| 7/04 Naprendszer (témazáró) | `7_04_naprendszer_tz` | `2026.2` | 85 p | **107 p** | +22 p | Jóváhagyott (aktív rubrika érvényes) |
| 8/01 Árösszehasonlítás | `01_arosszehasonlitas` | `2026.2` | 116 p | **122 p** | +6 p | Jóváhagyott (aktív rubrika érvényes) |
| 8/02 Ki mit tud | `02_ki_mit_tud` | `2026.2` | 159 p | **164 p** | +5 p | Jóváhagyott (aktív rubrika érvényes) |
| 8/03 Szállodai nyilvántartás | `03_szallodai_nyilvantartas` | `2026.2` | 129 p | **143 p** | +14 p | Jóváhagyott (aktív rubrika érvényes) |
| 8/04 Excel témazáró | `04_temazaro` | `2026.2` | 248 p | **254 p** | +6 p | Jóváhagyott (aktív rubrika érvényes) |

---

## Dolgozatonkénti tételes indoklás

### 5. évfolyam

#### 5/01 – Mappa- és fájlkezelés témazáró (`5_01_mappa_fajlkezeles`, `rubricVersion: 2026.4`, 30 p → **32 p**)
- **Eltérés (+2 p)**: Az eredeti 30 pontos kulcs (ponthatárok: `27–30`, `22–26`, `16–21`, `9–15`, `0–8`) 32 különálló, 1 pontos atomi tételre bontva (aktív ponthatárok: `29–32`, `24–28`, `18–23`, `10–17`, `0–9`; 10 mappa, 6 `.txt` létrehozás + 6 `.txt` tartalom, 3 Paint rajz létrehozás + 3 rajz + 4 fájlművelet). Dupla büntetés elleni `fallbackPaths` védelem és `requireAnyExisting` törlés-ellenőrzés.
- **Bizonyítási szintek (`5-Z06`)**:
  - *Közvetlenül igazolt végállapot:* a 10 mappa és 6 `.txt` fájl létezése, a `Monitor.bmp` bájtazonos másolata (`#13`), a `Számítógépház.bmp` célmappába kerülése és gyökérből való hiánya (`#15`), a `Lakat.bmp` Szoftver mappabeli megléte (`#26`).
  - *Helyettesítő végállapot-bizonyíték:* a `fallbackPaths` alapú létrehozás- és rajzpontok (`#8, #10, #12, #14, #24, #25`), valamint a `Lakat.bmp` törlése (`#29`, `requireParentDir` + `requireAnyExisting` alapján a végállapotból következtetve).
  - *Órai megfigyelés / nem bizonyítható a ZIP-ből:* az 1. feladat (TANULÓ meghajtóra navigálás) és a konkrét Paint szerkesztési menüparancs használata.
- **Kézzel ellenőrizendő**: A 6 `.txt` fogalom-meghatározás és a 3 Paint rajz tartalmi minősége a részletezőben megjelenő szöveg- és PNG előnézet alapján (előzetes állapot és 1-kattintásos elfogadás/elutasítás).

#### 5/02 – PowerPoint 1. gyakorlat (`5_02_ppt_gyakorlat_1`, `rubricVersion: 2026.6`, **23 p**)
- **Atomi bontás**: 22 különálló tétel (fájlnév 2 p + 21 db 1 pontos elem: diaszám, elrendezések, cím, `Készítette:` + név alcím, 2–3. dia képek és feliratformázások).

#### 5/03 – PowerPoint 2. gyakorlat (`5_03_ppt_gyakorlat_2`, `rubricVersion: 2026.6`, **46 p**)
- **Atomi bontás**: 45 különálló tétel (fájlnév 2 p + 1–3. dia + 4. dia Audi logó 6 elem + Audi felirat 5 elem + 5. dia STOP tábla/oszlop 5 elem + STOP felirat 4 elem + világosszürke háttér).

#### 5/04 – PowerPoint témazáró (`5_04_ppt_temazaro`, `rubricVersion: 2026.6`, 56 p → **62 p**)
- **Eltérés (+6 p)**: Az eredeti tanári kulcs öt részének összege `13 + 10 + 9 + 9 + 15 = 56 p` (eredeti ponthatárok: `50–56`, `42–49`, `31–41`, `17–30`, `0–16`). Az aktív rubrika 61 különálló atomi tételre bontja (`62 p`, aktív ponthatárok: `56–62`, `47–55`, `35–46`, `19–34`, `0–18`):
  - 1. rész – Mentés és 1. dia (`13 p` → `#1–#3, #7–#18`: **16 p**, `+3 p`: fájlnév `2 p`, pontos diaszám `1 p`, és a `fecskek.png` 5 atomi lépésre bontása);
  - 2. rész – 2. dia Füstifecske (`10 p` → `#4, #19–#27`: **10 p**, `0 p` eltérés);
  - 3. rész – 3. dia Molnárfecske (`9 p` → `#5, #28–#35`: **9 p**, `0 p` eltérés);
  - 4. rész – 4. dia Partifecske (`9 p` → `#6, #36–#43`: **9 p**, `0 p` eltérés);
  - 5. rész – Animációk (`15 p` → `#44–#61`: **18 p**, `+3 p`: a 2–4. dián külön 1–1 pont a kép és a feliratok `1 mp` időtartamára és sorrendjére).

---

### 6. évfolyam

#### 6/01 – Jegyzettömb (`6_01_jegyzettomb`, `rubricVersion: 2026.3`, 15 p → **17 p**)
- **Eltérés (+2 p)**: A beadott fájl pontos nevének ellenőrzése (`Szövegszerkesztés teszt.txt`) önálló 2 pontos tételként került be.
- **Szigorítás (`2026.3`)**: Túl sok beillesztésnél `−1 p` levonás; az egyetlen üres sor kizárólag pontosan a 4. sor (*„Minden áldott reggel!”*) után ér pontot; a szócsere kis-/nagybetűre, írásjelre, ékezetre és célversszakra (`1.` ill. `2.` versszak) szigorúan érzékeny, hibás vagy rossz helyen lévő alakokért levonás jár.
- **Kézzel ellenőrizendő / nem bizonyítható**: A beadott `.txt` fájlból nem állapítható meg, hogy a tanuló ténylegesen a vágólapot (másolás–beillesztés) és a Keresés–csere párbeszédablakot használta-e, vagy kézzel írta át a szöveget.

#### 6/02 – Betű- és bekezdésformázások (`6_02_betu_bekezdes`, 55 p → **64 p**)
- **Eltérés (+9 p)**: A mappába másolás helyett fájlnév-ellenőrzés (2 p); a 7 bekezdés térközének és kétoldali behúzásának atomi (bekezdésenkénti és `1 + 1 p`) bontása; a 12. tétel behúzás-visszaállítása (`0 pt`) és a 13. tétel középre zárt Webdings szimbólumsora (`4 × 2 + 1 p`, 5+ szimbólumnál `−1 p` levonással).
- **Kézzel ellenőrizendő**: Mappakezelés (ha órai követelmény).

#### 6/03 – Csillagászszakkör (`6_03_csillagasz`, 27 p → **28 p**)
- **Eltérés (+1 p)**: A korábbi 3 pontos mappa-/dokumentumlétrehozás helyett 2 pontos fájlnév-ellenőrzés; a térközök (`42 pt`, `210 pt`) és behúzás (`15,5 cm`) atomi `1 + 1 p` bontása; a csillagász kép atomi `9 p` bontása (Enter + beszúrás + helyes kép SHA-1 + körbefuttatás `1+1 p` + felső/alsó levágás kizárólag `12,4–12,6 cm` magasság mellett `2 p` + margóhoz igazítás `2 p`).
- **Kézzel ellenőrizendő**: Mappakezelés.

#### 6/04 – Lúdas Patika (`6_04_ludas_patika`, 57 p → **72 p**)
- **Eltérés (+15 p)**: A mintán szereplő, de az eredeti kulcsból kimaradt formázások beemelése (`Arial` + középre igazítás, `Garamond` 100%, *„Döbrög”* és 3 köztes cím félkövér, `Adagolás:` bal `3,5 cm` behúzás), atomi `1 + 1 p` térközök/behúzások (`0` tűréssel), valamint a két eredeti kép (`ludas_01.jpg`, `ludas_02.jpg`) atomi részpontozása és a levél/telefon szimbólum-katalógus.
- **Kézzel ellenőrizendő**: Mappakezelés.

---

### 7. évfolyam

#### 7/01 – Word ismétlés (`7_01_word_ismetles`, 43 p → **46 p**)
- **Eltérés (+3 p)**: A 6 pontos mappa-/dokumentumkészítés helyett 2 pontos fájlnév-ellenőrzés; atomi `1 + 1 p` térközök; `6 p` atomi képellenőrzés (`erdelyi1.png` SHA-1); pontos Office színkódok (`darkred = #C00000`, `darkblue = #002060`, `lightgray` 5 engedélyezett Office árnyalat).
- **Kézzel ellenőrizendő**: Mappakezelés.

#### 7/02 – Táblázatok (`7_02_tablazatok`, 44 p → **46 p**)
- **Eltérés (+2 p)**: Mappakészítés helyett fájlnév-ellenőrzés (2 p); az 1. sor `24 pt` utána térközének atomi `1 + 1 p` bontása; 3. sor `12 pt` közös pont; 10. sor középre igazítás; szigorú üres-cella szegélyelrejtés; teljes 6 soros `strictVMerge`; pontos Office oszloppaletták (`table_green`, `table_orange`, `table_blue`).
- **Kézzel ellenőrizendő**: Mappakezelés.

#### 7/03 – Táblázatok, tabulátorok (`7_03_tablazat_tabulator`, 48 p → **52 p**)
- **Eltérés (+4 p)**: A feladatkiírás szerinti 4. sor 1. oszlop cellafelbontás rögzítése; cím félkövér (+1 p) és `12/12 pt` atomi `1 + 1 p` térközök; törzscellák `6/18 pt` (`1 + 1 p`); aláírás fölötti utolsó pontsor `0 pt` (+1 p); szakaszalapú `Ctrl+Tab` (`<w:tab/>`) pontozás, amely mindkét érvényes táblázatszerkezetet (`Megoldás.docx` és `Megoldás2.docx`) 52/52-re értékeli.
- **Kézzel ellenőrizendő**: Mappakezelés.

#### 7/04 – Naprendszer témazáró (`7_04_naprendszer_tz`, 85 p → **107 p**)
- **Eltérés (+22 p)**: A `Címsor 1` „Új oldalra” követelményének tudatos elhagyása (a Word `TOC Heading` öröklése miatt a 7. évfolyamon nem tanított kézi kivételkezelést igényelne); atomi `1 + 1 p` térközök; 5 eredeti kép (`01–05.jpg` SHA-1, pontos `8 cm`, négyzetes `1 + 1 p`); képaláírások középre igazítása; 8 bolygónév félkövér + `Tartalom` szó narancs színe; váltakozó narancs táblázat.
- **Kézzel ellenőrizendő**: Mappakezelés és tartalomjegyzék frissítettsége (ha a tanuló nem frissítette mentés előtt).

---

### 8. évfolyam

#### 8/01 – Árösszehasonlítás (`01_arosszehasonlitas`, 116 p → **122 p**)
- **Eltérés (+6 p)**: A mappakövetelmény a munkafüzetből nem ellenőrizhető, helyette fájlnév (2 p) és munkalapnév (2 p); a cellaegyesítések (`2 p`), a 100%-os vízszintes/függőleges/átlós szegélyek és az egyéni formátumkódok önálló atomi ellenőrzésekre bontása.
- **Kézzel ellenőrizendő**: Mappa létrehozása és fájl elhelyezése.

#### 8/02 – Ki mit tud (`02_ki_mit_tud`, 159 p → **164 p**)
- **Eltérés (+5 p)**: A `B10:F10` összesítő sor pontosítása (`B10:E10` `SZUM`, `F10` `ÁTLAG`); az Arany 4 kitöltőszín 6 tartományának önálló pontozása; `HA` függvény pontos `>=` határérték- és ágszöveg-ellenőrzése; `DARABTELI` pontos argumentum-ellenőrzése.
- **Kézzel ellenőrizendő**: Mappakezelés.

#### 8/03 – Szállodai nyilvántartás (`03_szallodai_nyilvantartas`, 129 p → **143 p**)
- **Eltérés (+14 p)**: A fejléc celláinak (C3, D3, F3:G3, H3, A5:I5) külön tartalmi és formázási pontjai; az `I6:I15` oszlopban önálló 2 tizedesjegy-ellenőrzés; az eredeti kulcs elírt `H6/*$H$3` példaképletének javítása pontos `H6/$H$3` osztásra (szigorú operandus-sorrenddel).
- **Kézzel ellenőrizendő**: Mappakezelés.

#### 8/04 – Excel témazáró (`04_temazaro`, 248 p → **254 p**)
- **Eltérés (+6 p)**: A 4 elemes fájlnév-ellenőrzés (4 p); a két táblázat külső vastag kereteinek és a terméksorok közötti mind a 6–6 pontvonalnak a szigorú ellenőrzése; az `I25:I31` összetett képlet (`G25-G25*H25` / `G25*(1-H25)`) és `J25:J31` osztás szigorú szerkezeti ellenőrzése; `D19` `DARABTELI` belső `COUNTIF` függvénynévvel.
- **Kézzel ellenőrizendő**: Webes Excel megjegyzés (`D4`, `F4`, `F24`) tartalmi hitelessége (ha a diák webes Excelben dolgozott).
