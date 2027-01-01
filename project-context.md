# Projektkontextus – Informatika dolgozatjavító (5–8. évfolyam)

## Cél
Helyben futó, magyar nyelvű webalkalmazás általános iskolai (5., 6., 7. és 8. osztályos) informatika Fájlkezelés (`.zip`), PowerPoint (`.pptx`), Jegyzettömb (`.txt`), Word (`.docx`) és Excel (`.xlsx`) dolgozatok automatikus kiértékelésére, tanári felülbírálására, etalon anyagok tárolására és magyarázó `.html` riportok készítésére.

## Technológiai háttér
* **Verzió**: `2.5.7` (rubrika-verzió: `2026.2` / `6/01`: `2026.3` / `5/01`: `2026.4` / `5/02–5/04`: `2026.6`, lásd `PONTOZASI_MEGFELELTETES.md`)
* **Futtatókörnyezet**: Node.js v24.14.0 (hordozható példány: `runtime/node.exe`, így telepítés nélkül is fut).
* **Backend**: Express (`server.js`, port: **`3500`**), `multer` (memóriás fájlfeltöltés), `exceljs` (`.xlsx` olvasás), `jszip` + `fast-xml-parser` (`.docx`/`.pptx` XML elemzés és `.zip` csomagolás), `zlib` (BMP→PNG előnézet) + opcionális Windows PowerPoint COM dia-előnézet.
* **Frontend**: Tiszta HTML + CSS + vanilla JS (`public/index.html`, `public/styles.css`, `public/app.js`), `!important` nélkül, natív `alert`/`confirm` nélkül (egyedi `#dialog-modal`, `#etalon-modal`, `#help-modal`), `html { scrollbar-gutter: stable; }` ugrálásmentes modal megjelenítéssel, kattintható képnagyítóval (lightbox).
* **Adattárolás**:
  * `data/classes__<schoolYear>.json`: tanévenként elkülönített 5–8. évfolyamos osztályok és tanulói névsorok (`5.a–8.c`), stabil és azonos nevű tanulóknál is egyedi `studentId` azonosítókkal (a korábbi `data/classes.json` automatikusan a saját dátuma szerinti tanévhez migrált).
  * `data/sessions/<schoolYear>__<classId>__<rubricId>.json`: tanévenként, osztály + dolgozat páronként atomikusan mentett kiértékelési rekordok (`revision`, `rubricVersion`, sérült JSON `.corrupt.*.bak` mentéssel).
  * `src/etalon/<rubricId>/`: hordozható feladatkiírások, mintaképek, kiinduló és megoldásfájlok.

## Beépített dolgozatok (16 db)
* **5. évfolyam** *(véglegesítve és tesztelve, alapértelmezett fül)*: `5_01_mappa_fajlkezeles` (.zip, **32 p**), `5_02_ppt_gyakorlat_1` (.pptx, **23 p**), `5_03_ppt_gyakorlat_2` (.pptx, **46 p**), `5_04_ppt_temazaro` (.pptx, **62 p**).
* **6. évfolyam** *(véglegesítve és egységtesztelve)*: `6_01_jegyzettomb` (.txt, **17 p**), `6_02_betu_bekezdes` (.docx, **64 p**), `6_03_csillagasz` (.docx, **28 p**), `6_04_ludas_patika` (.docx, **72 p**).
* **7. évfolyam** *(véglegesítve és egységtesztelve)*: `7_01_word_ismetles` (.docx, **46 p**), `7_02_tablazatok` (.docx, **46 p**), `7_03_tablazat_tabulator` (.docx, **52 p**), `7_04_naprendszer_tz` (.docx, **107 p**).
* **8. évfolyam** *(véglegesítve és tesztelve)*: `01_arosszehasonlitas` (.xlsx, **122 p**), `02_ki_mit_tud` (.xlsx, **164 p**), `03_szallodai_nyilvantartas` (.xlsx, **143 p**), `04_temazaro` (.xlsx, **254 p**).

## Mappaszerkezet
* `server.js` – Express szerver, REST API végpontok (osztályok, KRÉTA import, munkamenetek, értékelés, Etalon, HTML/ZIP export).
* `inditas.bat` – Windows indító szkript (tiszta ASCII + CRLF, `runtime\node.exe` preferálása, 3500-as port ellenőrzése, böngésző automatikus megnyitása).
* `src/evaluator/helpers.js` – ExcelJS és közös segédfüggvények (tartományok, RGB + Office témaszínek, képletek, magyar függvénynevek, `0/1/2` pontos cellaegyesítés, szegélyek, számformátumok, ponthatárok).
* `src/evaluator/zipFolderEngine.js` – Mappa- és fájlkezelés (`.zip`) motor (CP852 + UTF-8 dekódolás, mappafa/másolás/kivágás/törlés, BMP→PNG előnézet, `.txt` szöveg-előnézet).
* `src/evaluator/pptxHelpers.js`, `src/evaluator/pptxEngine.js`, `src/evaluator/pptxPreview.js` – PowerPoint (`.pptx`) XML elemző, atomi kiértékelőmotor és sorbaállított Windows PowerPoint COM diánkénti előnézet-generátor.
* `src/evaluator/engine.js` – Excel (`.xlsx`) szabályzat-kiértékelő motor.
* `src/evaluator/txtEngine.js` – Jegyzettömb (`.txt`) kiértékelő motor (UTF-8 / BOM / UTF-16 / Windows-1250 dekódolás, szigorú kis-/nagybetű, írásjel- és helyesírási ellenőrzés, versszak-sorrend, túl sok beillesztésnél levonás).
* `src/evaluator/wordHelpers.js` – Word (`.docx`) XML elemző (`document.xml`, `styles.xml`, `numbering.xml`, `settings.xml`, fejléc/lábléc, képek `srcRect`/tükrözés/SHA-1, táblázatok, tabulátorok, szimbólumok).
* `src/evaluator/wordEngine.js` – Word (`.docx`) kiértékelő motor (100% szövegformázás, 0 tűréses térköz/behúzás/képméret, `1 + 1 p` atomi bontás, túlformázás-védelem `mustNotMatch`, Webdings/Wingdings szimbólumkatalógus, `Ctrl+Tab` pontvonalak).
* `src/evaluator/reportGenerator.js` – Önálló tanulói `.html` riport generátor (beágyazott `.txt`/PNG/PowerPoint dia-előnézetekkel és offline lightbox-szal).
* `src/evaluator/summaryExporter.js` – Nyomtatható / PDF-barát tanári összesítő `.html` riport generátor.
* `src/storage/classStore.js` – Osztályok és KRÉTA `tanulokexport.xlsx` (A és G oszlop) feldolgozása, magyar címbetűs névnormalizálás.
* `src/storage/sessionStore.js` – Munkamenet-mentés és visszatöltés.
* `src/rubrics/*.json` – A 16 dolgozat részletes, atomi pontokra bontott szabályzata.
* `public/` – Böngészős UI (`index.html`, `styles.css`, `app.js`).
* `Source/` – Eredeti tanári feladatkiírások, megoldókulcsok, megoldásfájlok és a KRÉTA `tanulokexport.xlsx` (futáshoz nem kell, pendrive-ról kihagyandó).

## Fontos üzleti szabályok
* **Port**: szigorúan `3500` (a `3000`-en más alkalmazások futhatnak).
* **Ponthatárok**: minden dolgozatnál egységesen `90–100%` (5), `75–89%` (4), `55–74%` (3), `30–54%` (2), `0–29%` (1).
* **Szigorúsági elv (6. évfolyam és Word/TXT)**: pontos térközök (`tolerancePt: 0`), pontos képméretek és behúzások (kivéve ahol a feladat „kb.”-t kér, pl. 6/03 levágás `12,4–12,6 cm`); szigorú kis-/nagybetű, ékezet és írásjel; túl sok beillesztésnél / szimbólumnál `−1 p` levonás; egész bekezdés túlformázása = `0 p`.
* **Atomi `1 + 1 p` elv**: behúzásoknál, kiemelt térközöknél és körbefuttatásnál `1 p` a funkció beállítása + `1 p` a pontos érték/típus.
* **Excel egyesítés**: minden cellaegyesítés `2 p` (pontos tartomány: `2 p`, hibás méretű egyesítés: `1 p`, nincs egyesítés: `0 p`).
* **Export fájlnevek**: `<Tanuló neve> - <Dolgozat rövid neve> - <ÉÉÉÉ-HH-NN_ÓÓ-PP>.html`, ZIP és összesítő HTML ugyanezen minta szerint.
* **Lezárás és felülbírálás**: kiértékelt tanuló sora inaktív; új fájl csak a megerősítéshez kötött *Újraolvasás* (`forceOverwrite=true`) gombbal olvasható be.
