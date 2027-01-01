# Változásnapló (CHANGELOG)

## [2.5.7] – 2027-01-01

### Tanévenkénti osztálynévsor-elkülönítés és archív védelem
* **Tanévhez kötött osztálynévsorok (`data/classes__<tanév>.json`)**: a [classStore.js](src/storage/classStore.js) és a [sessionStore.js](src/storage/sessionStore.js) minden tanév osztálynévsorát külön fájlban tárolja; más (korábbi vagy jövőbeli) tanév kiválasztásakor nem jelenik meg az aktuális tanév névsora és nem fut automatikus KRÉTA-import, amíg ahhoz a tanévhez nincs felvett névsor. A korábbi `data/classes.json` egyszeri migrációval automatikusan a saját `updatedAt`/módosítási dátuma szerinti tanévhez kerül, és egy sérült régi `classes.json` nem blokkolja a már ép éves névsorok olvasását és exportját.
* **Szerver-végpontok és archív export-védelem**: a [server.js](server.js) összes osztály- és exportvégpontja (`GET/POST/DELETE /api/classes`, `POST /api/classes/import-kreta`, értékelés és riportok) a kiválasztott `schoolYear` névsorával dolgozik; a `resolveAuthoritativeClassEvaluations()` névsorfájl nélküli archív munkamenetből is visszaállítja az osztálylistát és a rekordkulcsból kitölti a `studentId` mezőt.
* **Tanévváltás közbeni versenyhelyzet-védelem**: az [app.js](public/app.js) tanévváltáskor azonnal kiüríti az osztálylistát és a névsort, majd a kiválasztott tanév névsorát tölti be; a késve érkező osztálymentési, törlési és KRÉTA-import válaszok nem írják felül az új tanév nézetét, és a törlés megerősítése közben végrehajtott tanévváltás megszakítja a törlést.
* **Dokumentáció és tesztelés**: a [README.md](README.md) és a [project-context.md](project-context.md) frissült a `data/classes__<tanév>.json` fájlokkal és a migrációval; mind a **17 regressziós tesztcsoport** (`npm test`) és mind a **16 etalon** sikeres.

## [2.5.6] – 2027-01-01

### Felületi és `5/01` ZIP-visszajelzési finomhangolások
* **Pontos, egyértelmű `5/01` ZIP hibaüzenetek és figyelmeztetések**: a [zipFolderEngine.js](src/evaluator/zipFolderEngine.js) a szigorú (`0/1 p`) névegyezőség megőrzése mellett külön, egyértelmű okra bontva jelzi a talált eltéréseket (*ékezethibás név*, *elírt név*, *rossz mappa*, *eltérő nevű fájl a mappában*); a `findBestSimilarFileHint()` a fő és másodlagos (`fallbackPaths`) útvonalak jelöltjeit közös prioritási sorrendben rangsorolja; a csomagszintű figyelmeztetések a tételszinttel összhangban, három külön sorban jelenítik meg az *Előírttól eltérő nevű*, a *Rossz mappában lévő* és a *Nem várt* fájlokat.
* **Részletező modal fejléc, görgetés-visszaállítás és háttérzárolás**: a [styles.css](public/styles.css) fájlban az *Előzetes* kapszula és a pontszám egysoros maradt (`white-space: nowrap`), a `.modal-header` keskeny nézetben (`320–400 px`) tördelődik, így a cím és a bezárógomb is elfér, továbbá a háttér görgetésének tiltása kiterjedt a `html` gyökérelemre és a képnagyító `.img-lightbox` ablakra is (`overscroll-behavior: contain`). Az [app.js](public/app.js) `openDetailModal()` függvénye újranyitáskor mindig a tartalom tetejére görget (`scrollTop = 0`).
* **Tiszta többoldalas nyomtatás / PDF-mentés**: a [reportGenerator.js](src/evaluator/reportGenerator.js) és a [summaryExporter.js](src/evaluator/summaryExporter.js) valódi `@page { size: auto; margin: 12mm 14mm; }` oldalmargókkal és üres CSS Paged Media margin-boxokkal (`@top-left`–`@bottom-right { content: ""; }`) tünteti el a böngésző saját fejlécét és a `file:///` láblécet; a táblázatok soronkénti töréstiltásával megszűnt az üres záróoldal többoldalas összesítőnél.
* **Automatikus Súgó verziószinkron**: a [server.js](server.js) `/api/health` végpontja visszaadja a `package.json` verzióját (`2.5.6`), amellyel az [index.html](public/index.html) és az [app.js](public/app.js) automatikusan szinkronizálja a Súgó verziófeliratát.
* **Tesztelés**: mind a **17 regressziós tesztcsoport** (`npm test`) és mind a **16 etalon** sikeres.

## [2.5.5] – 2027-01-01

### 5. évfolyamos audit 5. (záró) kör (`5-P02`, `5-P09`, `5-P10`, `5-P11`, `5-Z07`, `5-I06`)
* **Szövegfutás-alapú betűformázás és diánkénti téma-öröklés (`5-P02`)**: a [pptxHelpers.js](src/evaluator/pptxHelpers.js) és [pptxEngine.js](src/evaluator/pptxEngine.js) a teljes látható szöveg minden nem-üres `<a:r>` futására ellenőrzi a betűtípust, betűméretet és betűszínt (a `<a:endParaRPr>` kihagyásával), a diánkénti `slide → slideLayout → slideMaster → theme` kapcsolatláncon keresztül (több témás bemutatóban is a helyes témából oldja fel a `+mn-lt`/`+mj-lt` betűtípusokat).
* **Kanonikus fő kép, JPEG metaadat- és újratömörítés-kezelés (`5-P09`)**: a `selectPrimaryPictureForSlide()` a dia összes képtételét ugyanarra a legnagyobb látható lefedettségű fő képre köti; a `parseMediaMeta()` kiszámolja a `COM`/`APPn` metaadatoktól mentes JPEG `pixelHash`-t (változatlan képadatú, JPEG-megjegyzéssel bővített fotó = `1/1 p`), a ténylegesen újratömörített, azonos képarányú (±2%) és nem-egyszínű kép pedig előzetes `1/1 p`-ot kap tanári jóváhagyással (`needsReview: true`), miközben az idegen mellékletkép automatikusan `0/1 p`.
* **Elrendezés szerkezet-elsőbbség és rejtett dia (`5-P10`)**: az üres és címdia elrendezés felismerésénél az OOXML szerkezet (`layoutType`, `layoutPlaceholderCount`, `layoutHasCtrTitle`) az elsődleges (az átnevezett üres elrendezés `1/1 p`, a `Blank` névre átnevezett 2 helyőrzős `obj` elrendezés `0/1 p`); rejtett dia (`show="0"`) esetén a diaszám tétel `0/1 p`.
* **Valódi témaszín-, `clrMap`/`clrMapOvr`- és átlátszóság-feloldás (`5-P11`)**: a `resolveColorRgba()` és `colorsVisuallyEqual()` feloldja a mesterdia `<p:clrMap>`, az elrendezés és a dia `<p:clrMapOvr><a:overrideClrMapping>` színleképezését, a témaszíneket (`lumMod`, `lumOff`, `tint`, `shade`) és az `alpha` átlátszóságot, örökölt háttérrel együtt.
* **UTF-16 BE dekódolás és `.txt` csonkolásjelzés (`5-Z07`)**: a [zipFolderEngine.js](src/evaluator/zipFolderEngine.js) támogatja az UTF-16 BE BOM-ot (`0xFE 0xFF`), és 1200 karakternél hosszabb `.txt` fájl esetén egyértelmű csonkolásjelzést tesz a szöveg-előnézetbe és a HTML-riportba.
* **Élő rubrika-alapú pontozási útmutató és rubrikaverzió (`5-I06`, `2026.6`)**: a [src/rubrics/index.js](src/rubrics/index.js) `rubricMeta` objektumából a [public/app.js](public/app.js) dinamikusan generálja a „Pontozási elvek” fejléc-kártyáját (verzió, tételszám, összpontszám, elvárt fájlnév, kézi jóváhagyásos tételek), az `5/04` leírásából kikerült a fájlnév-pontszám ellentmondása; az `5/02–5/04` rubrikák és a [PONTOZASI_MEGFELELTETES.md](PONTOZASI_MEGFELELTETES.md) `2026.6` verzióra emelve; mind a **17 regressziós tesztcsoport** (`npm test`) és mind a 16 etalon sikeres.

## [2.5.4] – 2026-12-31

### 5. évfolyamos audit 4. kör (`5-I01`, `5-I02`, `5-I03`, `5-I04`, `5-I05`, `5-I07`, `5-I08`)
* **Nem blokkoló PowerPoint előnézet, kényszerített makrótiltás és késői frissítés (`5-I01`)**: a [server.js](server.js) `POST /api/sessions/:classId/:rubricId/evaluate-student` végpontja PPTX feltöltéskor azonnal elvégzi és elmenti a pontozást (`slidePreviewPending: true`), a PowerPoint COM előnézet pedig a háttérben készül el és a [sessionStore.js](src/storage/sessionStore.js) `updateStudentSlidePreviews()` függvényével utólag frissül (a revízió, a kézi pontmódosítások és a megjegyzések megőrzésével). A [pptxPreview.js](src/evaluator/pptxPreview.js) `fs.mkdtempSync` hívása hibakezelt, a PowerShell COM szkript a megnyitás előtt kényszerítetten visszaellenőrzi a makrótiltást (`AutomationSecurity = 3`), a [app.js](public/app.js) részletezője pedig 90 másodpercig (`45 × 2 mp`) automatikusan frissít, valamint manuális **Előnézet frissítése** gombot kínál és ablakbezáráskor leállítja a lekérdezést.
* **Méretkorlát és részleges dia-előnézet jelzése (`5-I02`, `5-I03`)**: a bemutatónkénti előnézeti keret `1,5 MB` (`MAX_TOTAL_PREVIEW_BYTES`), a párhuzamos várólista korlátja `4` kérés (`MAX_PENDING_QUEUE`). Részleges előnézetnél (méret- vagy diakorlát miatt) a [pptxPreview.js](src/evaluator/pptxPreview.js) pontosan megadja a megjelenített és az elvárt diák számát és a hiány okát; a `.slide-preview-notice` csík kikapcsolt (`SKIP_PPTX_PREVIEW=1`), sikertelen és részleges előnézetnél is megjelenik a tanári részletezőben és a [reportGenerator.js](src/evaluator/reportGenerator.js) HTML-riportjában.
* **Fájltípus-specifikus forrás-címkék (`5-I07`)**: a tanári részletező és a letöltött tanulói HTML-riport `.pptx` esetén `Bemutató:`, `.zip` esetén `Leadás:`, `.docx`/`.txt` esetén `Dokumentum:`, `.xlsx` esetén `Munkalap:` címkét használ.
* **Dokumentáció és frissítési útmutató (`5-I04`, `5-I05`, `5-I08`)**: a [README.md](README.md) frissült az 5–8. évfolyamra (16 dolgozat, 5 fájltípus), a 6–8-as telepítésről való `Csak 5.` KRÉTA-import frissítési útra, az `5/01` ZIP leadásra, a PowerPoint COM előnézetre és az adatkezelési tudnivalókra. Mind a **17 regressziós tesztcsoport** (`npm test`) és mind a 16 etalon sikeres.

## [2.5.3] – 2026-12-31

### 5. évfolyamos audit 3. kör (`5-Z04`–`5-Z06`, `5-P03`, `5-P04`, `5-P07`, `5-P08`)
* **ZIP leadási útmutató, determinisztikus gyökér és végállapot-szövegezés (`5-Z04`, `5-Z05`, `5-Z06`)**: az `5/01` [Feladatkiírás.txt](src/etalon/5_01_mappa_fajlkezeles/Feladatkiírás.txt) kiegészült a Windows Intézővel követhető `.zip` csomagolási eljárással és az elfogadott képformátumokkal; a [zipFolderEngine.js](src/evaluator/zipFolderEngine.js) determinisztikus (kódpont-alapú) gyökérválasztást végez, több `Informatika` ág és Unicode NFC/NFD névütközés esetén figyelmeztet, és a fájlműveletek indoklása a tényleges végállapotot közli. A [PONTOZASI_MEGFELELTETES.md](PONTOZASI_MEGFELELTETES.md) elkülöníti a közvetlen végállapotot, a helyettesítő bizonyítékot és az órai megfigyelést.
* **Feliratok írásjelei és melléklet/internetes kép kezelése (`5-P03`, `5-P07`)**: az `5/02` és `5/03` kiírásokban a feliratok idézőjelben szerepelnek, a 11. pontban egységesült a `forgalom 2.jpg` név; az `exactText` (`allowedTrailingPunct`) a 2. dián a `.`, a 3. dián a `!` záróírásjelet fogadja el; a 3. dián a mellékelt `forgalom 2.jpg` automatikusan végleges `1/1 p`, minden más egyedi/internetes kép előzetes tanári téma-ellenőrzésre (`pending`) kerül.
* **Tanulónév-egyeztetés és fájlnév-pontosítás (`5-P04`, `5-P08`)**: a `startsWithAndHasName` valós névsori név esetén 2+ szavas készítőnévnél legalább 2 különböző névelem egyezését követeli meg (eltérésnél előzetes tanári ellenőrzés); a `filename_exact` részpontot csak ékezethibára vagy `<= 2` karakteres Levenshtein-elírásra ad; a `Megoldás.pptx` minták letöltéskor az elvárt fájlnéven érkeznek.
* **Rubrikaverzió (`5/02–5/04`: `2026.5`)**: mindhárom PowerPoint rubrika `2026.5` verzióra emelve; mind a **17 regressziós tesztcsoport** (`npm test`) sikeres.

## [2.5.2] – 2026-12-31

### 5. évfolyamos audit 2. kör (`5-F01`–`5-F05`, `5-P01`, `5-P05`, `5-P06`)
* **Valódi diasík-metszet és elforgatás-kezelés (`5-P01`, `5-F03`)**: a [pptxHelpers.js](src/evaluator/pptxHelpers.js) `computeVisibility()` függvénye figyelembe veszi a pozíciót, a méretet és az `<a:xfrm rot="...">` elforgatást is. A dián kívülre tolt vagy 90°-kal elforgatott, oldalsávokat fedetlenül hagyó háttérkép `0/1 p`-ot kap; a dián kívüli szövegdobozok és az egymásra takaró cím + leírás (`mustBeBelowTitle`) szintén pontlevonással járnak.
* **Audi logó és STOP KRESZ-tábla térbeli kapcsolatai (`5-P05`, `5-P06`)**: az Audi 4 körének `offsetOverlap` vizsgálata megköveteli az azonos átmérőt, a vízszintes sort és a valódi 2D átfedést (plusz idegen kör esetén a 4 logókör kiválasztásával); az Audi felirat a karikák alsó széle alá mért (`belowCircles`); a STOP felirat (`requireInsideOctagon`) és az oszlop igazítása kizárólag létező, látható nyolcszög mellett fogadható el.
* **Fecskefotók fajazonosítása és pixel-szintű háttéreltávolítás (`5-F02`, `5-F05`)**: az `5/04` 2–4. dia képei saját SHA-1 lenyomatukhoz és egyedi pixelméretükhöz (`889×1000`, `1501×1000`, `1140×760`) kötődnek; a `analyzePngPixels()` kibontja a PNG `IDAT` képadatát és ellenőrzi a valódi átlátszó háttér-arányt (`>= 5%`), a látható madár-arányt (`>= 3%`) és a színváltozatosságot (idegen `.wdp` melletti egyszínű, teljesen fedő RGBA PNG → `0/1 p`). A módosított, nem-egyszínű képek előzetes tanári jóváhagyásra (`needsReview`) kerülnek, PowerPoint-specifikus figyelmeztetéssel.
* **Animációs célobjektumok szigorítása (`5-F04`)**: a `pptx_animations` kizárólag belépési (`presetClass === "entr"`) hatásokat fogad el, és a képet, a címet, valamint az elvárt leírásszöveget (`subContains`) egyedi `spid` alapján köti össze (címre vagy idegen szövegdobozra irányított alcím-animáció → `58/62 p`).
* **Dokumentáció és rubrikaverzió (`5-F01`, `2026.4`)**: a [PONTOZASI_MEGFELELTETES.md](PONTOZASI_MEGFELELTETES.md) pontosítva az `5/04` eredeti `56 p` kulcsára (`56 → 62 p`, `+6 p`) az 5 pontcsoport tételazonosítós átvezetésével; mindhárom PowerPoint rubrika (`5/02`, `5/03`, `5/04`) `2026.4` verzióra emelve; mind a **17 regressziós tesztcsoport** (`npm test`) sikeres.

## [2.5.1] – 2026-12-31

### 5. évfolyamos audit 1. kör (`5-Z01`, `5-Z02`, `5-Z03`)
* **Tanári tartalmi jóváhagyás és előzetes értékelési állapot (`5-Z01`, P0)**: a `5/01` Mappa- és fájlkezelés 9 tartalmi tétele (`#3, #12, #14, #17, #19, #21, #25, #28, #32`) előzetes `1 p` mellett `needsReview: true, reviewStatus: "pending"` állapotot kap. A *Részletek / Módosítás* ablakban sárga ellenőrzési kártyán 1-kattintásos **Elfogadom (1 p)** / **Elutasítom (0 p)** gombokkal rögzíthető a döntés, amely a `PUT /api/sessions/.../student/...` mentéskor és visszanyitáskor is megmarad. Amíg van elbírálatlan tétel, az osztálylista, a statisztika, a modal fejléce, a tanulói HTML-riport és az osztályösszesítő egységesen **Előzetes** jelölést mutat; az utolsó döntés után az értékelés automatikusan véglegessé válik.
* **Bájtazonos `Monitor.bmp` másolás (`5-Z02`, P1)**: a 13. tétel kizárólag akkor ér `1 p`-ot, ha mindkét helyen megvan a fájl, bájtszinten azonos (`src.sha1 === dst.sha1`) és érvényes képfájl; eltérő tartalmú fájlokra `0/1 p`.
* **Valódi BMP, PNG és baseline/progresszív JPEG képadat-validáció (`5-Z03`, P1)**: a [zipFolderEngine.js](src/evaluator/zipFolderEngine.js) `validateImageFile()` ellenőrzi a BMP fejlécet és adatkeretet, a PNG teljes `IHDR`/`IDAT` (`zlib.inflateSync`)/`IEND` szerkezetét, valamint a baseline (`SOF0`/`SOF1`) és progresszív (`SOF2`) JPEG teljes Huffman MCU- és `SOS`-menet dekódolását `EOI`-ig. A csonkított, sérült vagy átnevezett fájlok `0/1 p`-ot kapnak hamis előnézet nélkül (`previewNote` jelzi az okot).
* **Rubrikaverzió (`5_01_mappa_fajlkezeles`: `2026.4`)**: a szigorított `5/01` rubrika `2026.4` verziót kapott (a [PONTOZASI_MEGFELELTETES.md](PONTOZASI_MEGFELELTETES.md) frissítve), és mind a **17 regressziós tesztcsoport** (`npm test`) sikeres.

## [2.5.0] – 2026-12-31

### 5. évfolyam teljes beépítése (Fájlkezelés `.zip` és PowerPoint `.pptx`)
* **Mappa- és fájlkezelés témazáró (`5_01_mappa_fajlkezeles`, `.zip`, `32` atomi tétel / `32 p`, `rubricVersion: 2026.3`)**: új [zipFolderEngine.js](src/evaluator/zipFolderEngine.js) értékelőmotor Windows Intéző **CP852 (IBM852)** + UTF-8 ékezetes ZIP fájlnév-dekódolással, külső tanulói burkolómappa automatikus lehántásával, kettős kiterjesztés (`.txt.txt`) felismeréssel, dupla büntetés elleni `fallbackPaths` védelemmel és `requireAnyExisting` törlés-ellenőrzéssel. A `.zip` dolgozatok kibontási biztonsági korlátja `100 MB`-ra bővült a nagy Paint `.bmp` fájlokhoz.
* **Beépített BMP → PNG tömörített előnézet és képnagyító**: a 24/32 bites Windows Paint `.bmp` rajzok (akár 15 MB-ig) külső csomag nélkül, Node.js `zlib` tömörítéssel ~10–40 KB-os PNG előnézetté alakulnak, kattintásra teljes nagyításban (lightbox) megnyithatók, és a `.txt` szövegekkel együtt a letöltött tanulói HTML-riportba is beágyazódnak.
* **PowerPoint értékelőmotor és 3 atomi dolgozat (`rubricVersion: 2026.3`)**: új [pptxHelpers.js](src/evaluator/pptxHelpers.js) és [pptxEngine.js](src/evaluator/pptxEngine.js) motor `<a:t xml:space="preserve">` szövegfutás-támogatással, `<p:grpSp>` csoportosított alakzatok koordináta-transzformációjával, szigorú `findTextShapeOnSlide` szűréssel, 50%-os áttetszőség-, háttéreltávolítás-, rétegrend- és animációellenőrzéssel:
  * `5_02_ppt_gyakorlat_1` – *Képeket kísérő szövegek* (`22` atomi tétel, **23 p**),
  * `5_03_ppt_gyakorlat_2` – *Gyakorlati feladat (Audi logó + STOP KRESZ-tábla)* (`45` atomi tétel, **46 p**),
  * `5_04_ppt_temazaro` – *A szabadság madarai* (`61` atomi tétel, **62 p**).
* **PowerPoint diánkénti előnézet és tételenkénti ugrógomb**: új [pptxPreview.js](src/evaluator/pptxPreview.js) (sorbaállított Windows PowerPoint COM JPG-exporttal, a tanár nyitott prezentációinak megőrzésével); telepített PowerPoint hiányában tájékoztató csík jelenik meg. A *Részletek / Módosítás* ablakban és a letöltött tanulói HTML-riportban is megjelenik a kattintásra nagyítható diacsík, valamint minden diához tartozó kártyán a közvetlen **`X. dia`** lightbox gomb.
* **Felületi és kézi javítási finomhangolások**: az **5. évfolyam** fül az első helyen és alapértelmezetten aktív induláskor; a KRÉTA alapértelmezett szűrő `5–8. évfolyam`-ra bővült (`5.a–5.c` névsorok betöltve); javítva a kézi pontmódosítás fel-le léptetése (élő objektumreferencia, helybeni frissítés és sorbaállított mentés tanulóváltásnál is), az 1-check-es kártyák belső szín- és pontszinkronja, valamint a `.check-item-score` egysoros megjelenítése.
* **Tesztelés**: a [tests/regression.test.js](tests/regression.test.js) **17 tesztcsoportja** (16 etalon, 1294 ponthatáreset, CP852 ZIP, 2,24 MB Paint BMP→PNG, PowerPoint COM előnézet és HTML-beágyazás) sikeresen fut.

## [2.4.2] – 2026-12-31

### Osztályösszesítő és Jegyzettömb-szigorítás
* **Tételazonosító alapú osztályösszesítő (`U-03`)**: a `summaryExporter.js` feladatonkénti osztály-elemzése tömbindex helyett kizárólag `item.id` alapján párosít, így eltérő tételsorrendnél sem torzul az átlag; eltérő `rubricVersion` értékek keveredésekor figyelmeztető sáv (`.version-warning`) jelenik meg.
* **Jegyzettömb további szigorítása (`T-01`, `T-02`, `rubricVersion: 2026.3`)**: az egyetlen üres sor kizárólag pontosan a 4. sor (*„Minden áldott reggel!”*) után ér `1` pontot (`expectedAfterLineNumber: 4`); a szócsere (`mentőcsónak → motorcsónak` és `lába → keze`) kizárólag a saját célversszakában (`stanzaIndex: 0` ill. `1`) ér pontot, a rossz helyen lévő előfordulások levonással járnak.
* **Rubrika-verziózás (`6_01_jegyzettomb`: `2026.3`)**: a szigorított `6/01` Jegyzettömb rubrika külön `2026.3` verziót kapott (a többi 11 dolgozat `2026.2`), a [PONTOZASI_MEGFELELTETES.md](PONTOZASI_MEGFELELTETES.md) bevezetője és összefoglaló táblázata (külön `Verzió` oszloppal) frissítve.
* **Excel-figyelmeztetések megjelenítése és lockfile-szinkron**: az `evaluation.warnings` (pl. hiányzó vagy elavult mentett képleteredmény) tájékoztató `.eval-warnings-box` sávban megjelenik a tanári részletező ablakban és a generált HTML-riportban is, a pontszám módosítása nélkül; a `package-lock.json` verziója szinkronizálva `2.4.2`-re.

## [2.4.1] – 2026-12-31

### Záró audit-javítások és biztonsági szigorítások
* **Jegyzettömb-motor (`T-01`, `T-02`)**: a `txt_blank_line_between` az `afterLine` (*„Minden áldott reggel!”*) alapján ellenőrzi, hogy az egyetlen üres sor valóban a versszakhatáron álljon (a versszak közepére tett üres sor `0/1 p`); a `txt_word_replaced` a hibás ékezetű vagy kis-/nagybetűhibás új szóalakokat (pl. extra `motorcsonak` / `MOTORCSÓNAK`) levonással bünteti (`2/3 p`).
* **Feltöltés tényleges fájltípus- és bájtkorlát-ellenőrzése (`T-04`, `S-03`)**: a `validateUploadedFile` értékelés és KRÉTA import előtt ellenőrzi a fájlkiterjesztést, a magic byte-okat és az Office ZIP belső szerkezetét (`word/document.xml` vs. `xl/workbook.xml`, hibás/átnevezett fájlnál `HTTP 400`). A szerver kérésenkénti tényleges beérkező bájtszámolással (`50 MB`), fájlonkénti korláttal (`25 MB`) és streamelt ZIP-kibontáskorláttal (`500` elem, `50 MB` tényleges kibontott méret → `HTTP 413`), valamint magyar nyelvű Multer JSON hibakezeléssel véd.
* **Word Nap alakzat tulajdonságainak saját alakzathoz kötése (`W-07`)**: a `wordHelpers.js` strukturáltan kinyeri az egyes `<wps:wsp>` alakzatok saját `<wps:spPr>` blokkját (`mc:Fallback` nélkül), így a `word_shape_sun` kitöltés-, körvonal- és effektuspontjai kizárólag magához a `prst="sun"` alakzathoz kötődnek (szomszédos alakzat tulajdonságai nem számítanak be).
* **Hordozható csomag és visszaállítási próba (`O-02`, `O-03`, `D-02`)**: `PORT` környezeti változó támogatása izolált tesztfuttatáshoz (alapértelmezett továbbra is `3500`); a hordozható `runtime\node.exe` globális `PATH` nélküli indítási, szintetikus névsoros E2E és `.corrupt.*.bak` visszaállítási próbája, valamint mind a 16 regressziós tesztcsoport (`npm test`) sikeres.

## [2.4.0] – 2026-12-31

### Excel-motor és értékelési szigorítások
* **Képletek szerkezeti és operandus-sorrend ellenőrzése (`X-02`)**: az osztás (`/`) és kivonás (`-`) szigorú bal/jobb operandus-sorrenddel vizsgálódik (a fordított `$H$3/H6` vagy `B6-C6` nem kap képletpontot), a kommutatív `*` és `+` mindkét sorrendet elfogadja, a `sub_and_mul` (`G25-G25*H25` / `G25*(1-H25)`) és a `SZUM`/`ÁTLAG`/`MIN`/`MAX`/`DARABTELI`/`HA` függvények tényleges argumentumlistája szerkezetileg ellenőrzött. A `02_ki_mit_tud` etalon `E10` cellája szinkronizálva (`=SUM(E5:E9)`).
* **Képlet és mentett eredmény (cache) elkülönítése (`X-03`)**: a hiányzó vagy elavult képleteredmény külön figyelmeztetést kap (`evaluation.warnings` és tételrészletezés), miközben a támogatott képleteknél a motor újraszámolással védi a helyes megoldást.
* **Szegély- és számformátum-pontosítás (`X-04`, `X-05`)**: `isDottedStyle` kizárólag `dotted`/`hair` vonalat fogad el (szaggatott kizárva); `inner_thin_borders` valódi belső cellaéleket vizsgál; `diagonal_border_cells` bármely irányt vagy X alakot elfogad, de tételenként egységes átlóirányt vár el (a témazáró 40. pontjának kiírása is pontosítva). A számformátum-vizsgálat (`isPercentFormat`, `hasTwoDecimals`, `isCurrencyFt`, `isCurrencyUsd`, `hasCustomUnit`) csak valódi formátumtokeneket és számhelyőrzőket fogad el.
* **Webes Excel megjegyzés szigorítása (`X-06`)**: kizárólag a kiválasztott munkalap adott fejléccellájához tartozó, egészében egyező *„Nem támogatott funkció.”* megjegyzés (klasszikus jegyzet, `[Szálas megjegyzés]` fallback és munkalaphoz kötött OOXML `threadedComments`) ad felmentést.
* **Munkalap-kiválasztás (`X-07`)**: több munkalap esetén a motor a látható, előírt nevű lapot választja; ha nincs egyértelmű látható találat (vagy az egyező lap rejtett), mentés nélkül HTTP `422` (`SHEET_SELECTION_REQUIRED`) választ ad és a felületen megjelenik a **Munkalap kiválasztása** modal.

### Word-motor szerkezeti javításai
* **Képazonosítás, örökölt stílusok és hiányzó célbekezdések (`W-01`, `W-02`, `W-03`)**: minden ábra saját `r:embed` kapcsolata (`word/_rels/document.xml.rels`) alapján kapja meg a `mediaHash` értékét; teljes `w:basedOn`/`w:pStyle` stílusöröklés-feloldás; a célbekezdés-arányok a várt teljes darabszámhoz viszonyítanak.
* **Táblázatok, tabulátorok és Naprendszer szerkezete (`W-06`, `W-07`)**: a `7/03` táblázatcímkék pontos `(row, col)` cellákhoz kötve, a pontvonalas tabulátorok cellánkénti felső korláttal és pozitív, nem ütköző pozícióval; a `7/04` tartalomjegyzék és oldalszám kizárólag valódi Word-mező (`TOC`/`PAGE`) alapján, mindkét lábléccel, üres első oldallal és a konkrét `imageIndex`-ű képhez kötött képaláírásokkal.

### Adatkezelés, tanévválasztó és tesztelés
* **Rubrika-verziózás és megfeleltetési jegyzék (`A-01`)**: `rubricVersion: "2026.2"` minden rubrikán és mentett értékelésen, valamint elkészült a tételes [PONTOZASI_MEGFELELTETES.md](PONTOZASI_MEGFELELTETES.md).
* **Azonos nevű tanulók és ID-alapú összesítő (`D-05`, `U-03`)**: KRÉTA importnál és kézi szerkesztésnél is külön stabil `studentId`; a névsoros összesítő kizárólag `studentId` alapján párosít.
* **Teljes körű tanévkezelés (`D-06`)**: tanévenként elkülönített munkamenetfájlok, `GET /api/school-years` végpont, látható **Tanév** választó a fejlécben (minden munkamenet- és exportkérésben továbbítva), azonnali nézet-ürítés és késői konfliktus-védelem tanévváltáskor.
* **Kézi mentés állapotjelzése és revízió-ütközés (`U-02`, `D-03`)**: `revision` alapú optimista zárolás (`409 Conflict` két nyitott fül ellen), mentésállapot-sáv, piszkozat-megőrzés, újrapróbálás és visszaállítás.
* **Elszigetelt regressziós tesztkészlet (`O-04`)**: `APP_DATA_DIR` támogatással a `tests/regression.test.js` 15 tesztcsoportja teljesen elkülönített ideiglenes mappában fut, a valós `data/` mappa érintése nélkül.

## [2.3.0] – 2026-12-31

### Kritikus (P0) audit-javítások
* **Szigorú százalékos ponthatárok és jegyegyezőség (`P-01`)**: a `calculateGrade()` és a `buildThresholds()` (`Math.ceil`) egységesen szigorú százalékhatárokat (`≥ 90%`, `≥ 75%`, `≥ 55%`, `≥ 30%`) használ a szerveren és a böngészőben is — mind a 12 dolgozat **1127** egész pontértékén `0` eltérés. A régi mentett rekordok betöltéskor automatikusan az aktuális `thresholds` táblával jelennek meg.
* **Stabil Word maximum hiányos/üres beadásnál (`P-03`)**: új `getExpectedCheckMax()` segédfüggvény a `wordEngine.js`-ben; üres vagy csonka Word-dokumentum esetén sem csökken a pontmaximum és nem keletkezik `NaN` (`6/02`: `64`, `6/04`: `72`).
* **Excel `HA` függvény pontos határérték- és ág-ellenőrzése (`X-01`)**: külön kezelt `>=` (`02_ki_mit_tud`) és `>` (`04_temazaro`) relációs operátorok (logikailag ekvivalens inverz ágakkal együtt), valamint pontos, idézőjelek közé zárt ágszöveg-egyezés (`extractQuotedLiteral`).
* **Helyi hálózati kötés és Host/Origin védelem (`S-01`)**: a szerver explicit `127.0.0.1:3500` loopback címre köt, és blokkolja az idegen `Host` / `Origin` kéréseket.
* **Szerveroldali adatintegritás (`D-01`)**: feltöltéskor osztály- és tanuló-ellenőrzés a hiteles névsorból; kézi mentéskor (`PUT`) a szerver csak a tétel-pontokat (`[0, max]`) és megjegyzéseket fogadja el és újraszámol; a HTML-, ZIP- és Összesítő-exportok kötelezően a szerveren mentett hiteles rekordokból készülnek.
* **Multer frissítése (`S-02`)**: `multer@2.5.0` verzióra frissítve.

### Kiemelt (P1) és üzemeltetési javítások
* **Atomikus JSON-mentés és sérült fájl védelme (`D-02`)**: `*.tmp` + `fs.renameSync` atomikus írás a `classStore.js` és `sessionStore.js` modulokban; szintaktikailag vagy szerkezetileg hibás JSON esetén `.corrupt.<timestamp>.bak` biztonsági mentés készül és hibát jelez.
* **Szűrt KRÉTA import és üres osztálylista védelme (`D-04`)**: szűrt import csak az érintett évfolyam(ok) osztályait cseréli; az automatikus inicializálás csak hiányzó `classes.json` esetén fut le.
* **Frontend versenyhelyzet- és mentéskezelés (`U-01`, `U-02`, `U-05`)**: kérés-sorszámozás (`sessionLoadSeq`), kontextusrögzítés feltöltésnél, törlésnél (még a megerősítés előtt) és kézi mentésnél, `PUT` hibaellenőrzés, valamint a `#detail-modal` és `#etalon-modal` `.filter-chip` fülek szétválasztása.
* **Egészségellenőrzés, indítás és etalon tisztítás (`O-01`, `O-02`, `A-02`)**: új `GET /api/health` végpont, egészségellenőrzéses `inditas.bat` (ASCII + CRLF) + `.gitattributes`, valamint a duplikált `Árösszehasonlítás.xlsx` eltávolítása és a kiírás 5. pontjának pontosítása.
* **Követett regressziós tesztcsomag (`O-04`)**: `tests/regression.test.js` (`npm test`), amely 1127 pontértéket, mind a 13 etalonmegoldást, üres Word-stabilitást, Excel `HA` és TXT szigorúsági eseteket ellenőriz.

## [2.2.1] – 2026-12-30

### 8. évfolyam – Excel motor szigorítása
* **100%-os szegélyellenőrzés (`engine.js`)**: a `horizontal_border` és `vertical_border` ellenőrzéseknél megszűnt a 80%-os tűrés, minden érintett cellánál kötelező a szegély.
* **8/04 Témazáró (`04_temazaro.json`)**: a 14. és 42. tételnél mind a 6–6 terméksor közötti pontvonal ellenőrzésre kerül (`5–11. sor` és `25–31. sor`), nem csak az első sor alatt.
* **Szigorú `HA` függvény ellenőrzés (`if_formula_rows`)**: a relációs operátor (`>=`, `>`, `<=`, `<`) és az igaz/hamis ágak sorrendjének logikai összhangja is ellenőrzésre kerül.

### Felület (UI)
* **Alapértelmezett évfolyam**: az alkalmazás megnyitásakor alapértelmezetten a **6. évfolyam** fül aktív.

## [2.2.0] – 2026-12-30

### 7. évfolyam – Teljes körű szigorítás és véglegesítés (100%-osan tesztelve)
* **7/01 – Word ismétlés (`.docx`, 46 p)**:
  * Javítva a `<wp:wrapNone/>` XML-tag olvasása (pontos *Szöveg elé* körbefuttatás), a `fejedelem` vs. `Erdélyi Fejedelemség` szelektor-ütközés (`exactText`), és a `Gyulafehérvár` vs. területek ütközése.
  * Pontos Word alapszínek: `darkred` = kizárólag `#C00000` (sima piros `#FF0000` kizárva), `darkblue` = kizárólag `#002060`.
  * Halványszürke árnyékolás (`lightgray`): pontosan az 5 elfogadott Office árnyalat (*Fehér 1. háttér 5/15/25% sötétebb*, *Világosszürke 2. háttér / 10% sötétebb*); mindkét kereten az összes bekezdésre pontos `12 pt` távolság mind a 4 oldalon (`0` tűrés).
  * Atomi `1 + 1 p` térközök (`24 pt`, `12 pt`, `0` tűrés) és atomi kép (`6 p`: beszúrás + eredeti `erdelyi1.png` SHA-1 + pontos `4,6 cm` + körbefuttatás `1 + 1 p` + jobb margó); kezdőbetűknél túlformázás-védelem.
* **7/02 – Táblázatok (`.docx`, 46 p)**:
  * 1. sor `24 pt` utána térköz atomi `1 + 1 p` (`0` tűrés); 3. sor (`1950`, `1980`, `2011`) pontos `12 pt` közös pontja pótolva; 10. sor középre igazítása bevonva.
  * Szigorú üres-cella szegély elrejtés (minden érintett üres cellán), teljes 6 soros függőleges cellaegyesítés (`strictVMerge`), valamint pontos Office oszloppaletták (`table_green`, `table_orange`, `table_blue`) teljes oszlopblokkokra ellenőrizve.
* **7/03 – Táblázatok, tabulátorok (`.docx`, 52 p)**:
  * Beemelve a cím félkövér (`1 p`), cím előtte/utána `12 pt` (`1 + 1 p`), törzscellák előtte `6 pt` / utána `18 pt` (`1 + 1 p`, minden törzscellán, `0` tűrés), és az utolsó pontsor (aláírás fölött) utána `0 pt` (`1 p`).
  * `Times New Roman` és `11 pt` 100%-os ellenőrzése (`0` tűrés); tényleges `<w:tab/>` karakterek számlálása (`tabCharCount`) a pontvonalas tabulátorszakaszoknál.
* **7/04 – Naprendszer témazáró (`.docx`, 107 p)**:
  * Magyar (`Cmsor1`/`Cmsor2`) és angol (`Heading1`/`Heading2`) címsorstílusok egységes felismerése; `Címsor 1`-ből pedagógiai okból törölve az *„Új lapon kezdődik”* követelmény (Word `TOC Heading` öröklés miatt).
  * Képaláírások (`<w:txbxContent>`) kiolvasása és középre igazítás ellenőrzése (`word_caption`: `1 p` szöveg + `1 p` középre), lábléc páratlan bal / páros jobb oldalszám-igazítás ellenőrzése (`footerMeta`).
  * 5 kép atomi pontozása (`01–05.jpg` SHA-1, pontos `8 cm`, négyzetes `1 + 1 p`, jobb margó), váltakozó narancs táblázat + `6/6 pt` (`1 + 1 p`), mind a **8 bolygó** félkövér túlformázás-védelemmel (`8 p`) + *„Tartalom”* szó narancs (`1 p`), Nap alakzat pontos narancs kitöltéssel (*Narancs 2. jelölőszín* oszlop / alapszín).

### Egyéb javítások és karbantartás
* **Kártya-pontszámok (`src/rubrics/index.js`)**: `computeCheckMax()` kiegészítve a `blocks`, `alternatingOrange`, `allMustMatch`, `word_caption` és `word_toc_title_color` típusokkal — mind a 12 kártya pontszáma 100%-ban egyezik a kiértékelő motorral.
* **Adatvédelmi `.gitignore`**: létrehozva a projekt gyökerében (`node_modules/`, `runtime/`, `data/`, `Source/` és ideiglenes fájlok kizárása).

## [2.1.0] – 2026-12-30

### Újdonságok
* **Dolgozat-specifikus „Pontozási elvek” fül**: a *Dolgozat anyagai* modal ablak új, 4. füle kizárólag az adott dolgozatra érvényes, atomi lebontású pontozási szabályokat és minden tételnél a pontos `0 p` / levonási feltételeket jeleníti meg (redundáns ponthatár-ismétlés nélkül).
* **Atomi `1 + 1 p` rendszer (6. évfolyam)**: a behúzásoknál és térközöknél külön `1 p` jár a funkció beállítására (`> 0`) és `+1 p` a pontos értékre; a képeknél külön `1 p` a beszúrásra, `1 p` az eredeti képre (SHA-1 ellenőrzés) és `1 + 1 p` a körbefuttatásra.

### 6. évfolyam – Teljes körű szigorítás és véglegesítés (100%-osan tesztelve)
* **6/01 – Jegyzettömb (`.txt`, 17 p)**:
  * Windows-1250 (magyar ANSI), UTF-8, UTF-8 BOM és UTF-16 LE/BE karakterkódolások támogatása (`decodeTxtBuffer`).
  * Szigorú kis-/nagybetű, írásjel- és helyesírási ellenőrzés (nincs kisbetűsítés, nincs írásjel-levágás).
  * Levonás túl sok beillesztésnél (`−1 p` felesleges soronként/előfordulásonként), versszakonkénti sorrend-ellenőrzés kettős büntetés nélkül, szóhatáros keresés–csere ellenőrzés (az ékezethibás `motorcsonak` = `0 p`, a megmaradt/elírt `mentöcsonak` levonással jár).
  * Pontos üres sor ellenőrzés: csak a két versszak között lehet pontosan 1 üres sor (2 Enter); 1 Enter, 3+ Enter vagy versszakon belüli üres sor = `0 p`.
* **6/02 – Betű- és bekezdésformázás (`.docx`, 64 p)**:
  * Teljes szöveg 100%-os ellenőrzése (`minRatio: 1`), `tolerancePt: 0` minden térköznél (`12 pt`, `72 pt`, `0 pt`).
  * Teljes 2. és utolsó mondatok vizsgálata (a frissített `Megoldás.docx` alapján a 4. bekezdés `pl. fuvola, furulya stb.)` végéig) és túlformázás-védelem (`mustNotMatch` — az egész bekezdés formázása = `0 p`).
  * Független 1 Enter (`1 p`) + szigorú kis-/nagybetűs és kettőspontos mondat (`1 p`) kettős büntetés nélkül, fallback szelektor a 11. tétel 6 formázási pontjának megőrzéséhez.
  * Szigorú Webdings szimbólumsor (`fejhallgató`, `hangjegy`, `szintetizátor`, `magnó`) 5+ szimbólumnál `−1 p` levonással; a fekete is számíthat külön színnek (`3 színes + 1 fekete = 4/4 p`), de 1 szín = `0/4 p`.
* **6/03 – Csillagászszakkör (`.docx`, 28 p)**:
  * Szigorú, teljes bekezdéses 3 mondat-ellenőrzés (`strictExact`), 100% Segoe UI Black / 20 pt, mind a 3 bekezdés sötétkék alapszövege, teljes `pénteken ½ 3-kor` lila kiemelés + túlformázás-védelem.
  * Kép hiányánál előforduló `NaN` hiba javítva; az üres bekezdést kifejezetten a 2. és 3. szövegbekezdés között vizsgálja; a felső/alsó levágás (`1 + 1 p`) kizárólag `12,4–12,6 cm` magassággal együtt ér pontot.
  * Pontos térköz-ellenőrzés tűrés nélkül (`tolerancePt: 0` a `42 pt` és `210 pt` térközöknél), célzott bekezdés-szelektorral.
* **6/04 – Lúdas Patika témazáró (`.docx`, 72 p)**:
  * Beemelve az összes hiányzó feladatkiírás-elem: `Arial` + középre igazítás (*Lúdas Matyi csodaturmixa*), `Garamond` (`100%`), *„Döbrög”* félkövér, 3 köztes cím félkövér (`3 p`), *„Adagolás:”* cím bal `3,5 cm` behúzása (`1 + 1 p`), mind az 5 felsoroláselem ellenőrzése.
  * Levél/boríték és telefon ikon katalógus (Webdings, Wingdings, Wingdings 2 és Unicode — más ikon = `0 p`).
  * Atomi `1 + 1 p` a `30 pt`/`48 pt` térközöknél és `3,5 cm` behúzásoknál; `0` tűrés a térközöknél, behúzásoknál és képméreteknél (`2,5 cm`, `10 cm`); eredeti képfájlok (`ludas_01.jpg`, `ludas_02.jpg`) SHA-1 ellenőrzése.

### 7. évfolyam – Frissítések
* **7/03 – Táblázatok, tabulátorok (`.docx`, 44 p)**: kizárólag `Ctrl + Tab` (`<w:tab/>`) + pontvonalas kitöltés (`leader="dot"`) ér egységesen `2 p / szakaszt`; mind az egy- (`Megoldás2.docx`), mind a kéttabulátoros (`Megoldás.docx`) elrendezés 100%-osan elfogadott; javítva a 4. sor bal oldali cellafelbontásának leírása.

### Felület (UI) javítások
* **Fix magasságú *Dolgozat anyagai* modal (`82vh`)**: a fülek közötti váltáskor az ablak magassága többé nem ugrál.
* **Háttérgörgetés tiltása és ugrálás megszüntetése**: nyitott modal ablaknál a háttér nem gördül (`body:has(.modal-backdrop:not(.hidden)) { overflow: hidden; }`), a `html { scrollbar-gutter: stable; }` szabály pedig megakadályozza a háttér vízszintes elmozdulását nyitáskor és bezáráskor.
* **Egységes dolgozatkártyák**: minden évfolyamon egysoros kártyacím és két soros leírás, így a kártyák magassága azonos marad.

## [2.0.0] – 2026-12-30

### Újdonságok
* **Teljes 6–7–8. évfolyamos támogatás (12 dolgozat)**: az alkalmazás neve *Informatika dolgozatjavító* lett, a felület tetején évfolyam-választó fülekkel (**6. évfolyam · Word / Jegyzettömb**, **7. évfolyam · Word**, **8. évfolyam · Excel**).
* **KRÉTA 6–8. évfolyamos osztályok betöltése**: automatikusan betöltésre került a teljes felső tagozat (`6.a, 6.b, 6.c, 7.a, 7.b, 7.c, 8.a, 8.b, 8.c`).
* **Új Jegyzettömb (`.txt`) és Word (`.docx`) kiértékelő motor (`fast-xml-parser` + `jszip`)**: szövegsorok, keresés–csere, oldalbeállítás/tájolás, karakter- és bekezdésformázás, térközök, behúzások, szimbólumok, képek (méret, körbefuttatás, margóhoz igazítás, tükrözés), felsorolás, szegély/árnyékolás, táblázatok (egyesítés, szövegirány, szegély elrejtés, színek), pontvonalas tabulátorok, címsorstílusok, fejléc/lábléc, tartalomjegyzék és Nap alakzat ellenőrzése.
* **„Dolgozat anyagai” (Etalon) modal ablak**: minden dolgozathoz 3 fülön elérhető a vágólapra másolható *Feladatkiírás*, az aktív JSON szabályzatból élőben generált *Megoldókulcs* (százalékos ponthatárokkal), valamint a letölthető *Minta / Fájlok* (képelőnézettel).
* **Százalékos ponthatárok**: minden megoldókulcsban és tanulói `.html` riportban megjelennek a százalékos határok (`90–100%`, `75–89%`, `55–74%`, `30–54%`, `0–29%`).

## [1.0.1] – 2026-12-28

### Javítások
* **`inditas.bat` Windows kompatibilitás javítása**: a `chcp 65001` kódolásváltás és az UTF-8/LF sorvégek miatt a `cmd.exe` elcsúsztatta a parancsok beolvasását (hibásan `time` parancsként értelmezve a `timeout`-ot). A fájl tiszta ASCII kódolásra és szabványos Windows CRLF sorvégekre lett átalakítva, így Fájlkezelőből dupla kattintással is hibátlanul indul.

## [1.0.0] – 2026-12-28

### Újdonságok
* **Excel-ellenőrző motor (`exceljs`)**: képletek, függvények (`SZUM`, `ÁTLAG`, `MIN`, `MAX`, `DARABTELI`, `HA`), abszolút cellahivatkozások (`$`), egyéni és pénznem-számformátumok, webes Excel megjegyzések, betűformázások, igazítások, színek (RGB és Office témaszínek), szegélyek (vastag, vékony, pontvonal, átlós) és cellaegyesítések (`0 / 1 / 2` pontos rendszer) ellenőrzése.
* **4 dolgozat-szabályzat (`src/rubrics/*.json`)**: 01 – Árösszehasonlítás (122 p), 02 – Ki mit tud (164 p), 03 – Szállodai nyilvántartás (143 p), Témazáró dolgozat (254 p), egységes 90% / 75% / 55% / 30% ponthatár-rendszerrel.
* **Osztálykezelés és KRÉTA import**: automatikus inicializálás a `tanulokexport.xlsx` fájlból (`8.a`, `8.b`, `8.c`), kézi osztálykezelés és új KRÉTA export betöltése a böngészőből.
* **Névsor alapú böngészős felület (`localhost:3500`)**: fix oszlopszélességű táblázat, névre kattintós tallózás, kiértékelt tanulók automatikus lezárása, megerősítéshez kötött *Újraolvasás*, kézi pont-felülbírálás és megjegyzés, munkamenet-mentés (`data/sessions/`).
* **Egyedi modal párbeszédablakok**: a natív böngészős `alert` és `confirm` ablakok teljes kiváltása, valamint beépített *Súgó* modal a fejlécben.
* **HTML- és ZIP-export**: önálló tanulói `.html` riport, nyomtatható / PDF-be menthető tanári összesítő `.html` riport (jegyeloszlással és feladatonkénti osztály-elemzéssel), dátumozott és dolgozatnévvel ellátott fájlnevekkel.
* **Hordozható Windows indítás**: `runtime\node.exe` és felokosított `inditas.bat` telepítés nélküli futtatáshoz.
