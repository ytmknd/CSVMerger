# CSVMerger

Merge two or more CSV files into one, entirely in your browser.

**[Open the app](https://ytmknd.github.io/CSVMerger/)** (https://ytmknd.github.io/CSVMerger/)

Your files are never uploaded: all processing happens locally on your device. The user interface is in Japanese.

## Features

- **Append rows**: stack files with the same kind of data. Columns are matched by name, so their order can differ between files. You can also add a source file name column and remove fully duplicated rows.
- **Join by key column**: combine rows that share the same ID. You can keep all rows of the first file (left join), only rows matched in every file (inner join), or all rows (full outer join).
- **Mixed encodings**: Shift_JIS, UTF-8 and UTF-16 with a BOM are detected automatically. You can change the encoding per file, including to EUC-JP.
- **Delimiter detection**: comma, tab and semicolon.
- **Values stay as text**: leading zeros such as `001` are preserved in the saved file.
- **Preview and notices**: check the first 100 rows, along with notices about unmatched rows, duplicate keys and missing columns.
- **Export** as UTF-8 with BOM or Shift_JIS. You are warned before saving if any characters cannot be represented in Shift_JIS.

## Usage

1. Drop your CSV files onto the page, or select them with the button. Reorder or remove them as needed.
2. Choose whether to append rows or join by a key column.
3. Check the preview, then choose a file name and encoding and save.

To run it offline, download this repository and open `index.html`. Keep `csv-core.js` in the same folder. There is nothing to install or build.

## Limitations

- Only one key column can be selected per file.
- Results are limited to 2,000,000 rows.
- Output is always comma-separated.
- Excel may drop leading zeros when it opens a CSV file directly. The saved file still contains them unless you overwrite it from Excel.

## Development

The app is plain HTML, CSS and JavaScript with no dependencies.

| File | Purpose |
| --- | --- |
| `index.html` | User interface |
| `csv-core.js` | Parsing, merging and encoding |
| `csv-core.test.js` | Unit tests |

Run the tests with Node.js:

```sh
node --test
```
