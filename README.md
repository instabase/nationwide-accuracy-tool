# Accuracy Tool

A comprehensive web application for comparing AI extraction results against ground truth data. Designed specifically for validating AIHub Instabase runs, this tool provides detailed accuracy metrics, field-by-field comparisons, and powerful filtering capabilities.

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Installation](#installation)
- [Quick Start](#quick-start)
- [Configuration](#configuration)
- [Loading Data](#loading-data)
- [Using the Tool](#using-the-tool)
- [Comparison Modes](#comparison-modes)
- [Export &amp; Reporting](#export--reporting)
- [Data Formats](#data-formats)
- [Advanced Features](#advanced-features)
- [Troubleshooting](#troubleshooting)

## Overview

The Accuracy Tool is a React + TypeScript + Vite application that:

- Fetches extraction results from AIHub Instabase API using Run IDs
- Compares actual results against golden/ground truth data (from Excel or other runs)
- Provides comprehensive accuracy metrics (TP, FP, FN, TN, Precision, Recall, etc.)
- Offers side-by-side document preview with field-level comparisons
- Supports multiple data types: strings, numbers, lists, JSON objects, and tables
- Features advanced comparison modes with customizable rules
- Exports detailed metrics and mismatch reports to Excel

## Features

### Core Capabilities

- **Multi-Run Support**: Load and compare results from multiple Run IDs simultaneously
- **Flexible Ground Truth**: Use either Excel files or other Instabase runs as golden data
- **Document Preview**: Side-by-side view of documents (PDF/images) with extracted fields
- **Advanced Filtering**: Filter by document, field, confusion matrix (TP/FP/FN/TN), document class
- **Real-time Metrics**: Overall and per-document accuracy, automation rate, validated accuracy
- **Table Comparison**: Multiple strategies for comparing tabular data (whole table, row-level, cell-level)
- **String Matching**: Exact or fuzzy matching with normalization options
- **Field Rules**: Custom rules for specific fields with alternative correctness conditions
- **Caching**: Intelligent caching to avoid re-fetching data on page refresh
- **Export**: Export comprehensive metrics and value-level comparisons to Excel

### Data Type Support

- **Strings**: With normalization (case, whitespace, leading zeros)
- **Numbers**: Numeric comparison with optional tolerance
- **Lists**: Order-sensitive or order-insensitive comparison
- **JSON Objects**: Deep structural comparison
- **Tables**: Advanced row matching with configurable strategies

## Installation

### Prerequisites

- Node.js 18+
- npm or yarn
- Access to AIHub Instabase API (base URL and authentication token)

### Setup

1. **Clone the repository**:

   ```bash
   cd accuracy-tool
   ```
2. **Install dependencies**:

   ```bash
   npm install
   ```
3. **Start development server**:

   ```bash
   npm run dev
   ```
4. **Build for production**:

   ```bash
   npm run build
   ```
5. **Preview production build**:

   ```bash
   npm run preview
   ```

## Quick Start

### Basic Workflow

1. **Open Settings** (⚙️ icon in header)
2. **Configure API Access**:

   - Enter your Instabase Base URL (e.g., `https://your-instance.instabase.com`)
   - Paste your authentication token
   - Add one or more Run IDs to compare
3. **Load Ground Truth Data**:

   - **Option A**: Click "Goldens" button to upload an Excel file, this does not work right now
   - **Option B**: Enable "Use Golden Runs" in settings and enter Golden Run IDs
4. **Import Documents** (optional but recommended for preview):

   - Click "Docs" button to select a folder of PDFs/images
   - Right-click "Docs" to toggle between folder and file selection
5. **View Results**:

   - Metrics appear in the header bar
   - Browse documents in the left panel
   - View field comparisons in the right panel
   - Click any document to see its preview and fields
6. **Filter & Analyze**:

   - Use document/field search boxes
   - Filter by confusion (TP, FP, FN, TN)
   - Filter by document class (if splits are detected)
   - Toggle between "Fields" and "Records" view
7. **Export**:

   - Click "Export" (📥) button to download Excel report
   - Report includes field metrics, document metrics, and detailed value comparisons

## Configuration

### Settings Modal (⚙️)

Access the settings modal to configure:

#### API Configuration

- **Base URL**: Your Instabase instance URL
- **Token**: Authentication bearer token
- **IB-Context**: (Optional) Context path for Instabase API (e.g., `user/repo/path`)
- **Run IDs**: One or more Run IDs to analyze (comma-separated or one per line)

#### Optional Settings

- **Include Confidence Scores**: Fetch confidence values with results
- **Include Validation Results**: Include validation status (for automation rate calculation)
- **Include Source Info**: Additional metadata from the API
- **Runtime Config JSON**: Additional JSON configuration for the API request

#### Golden Data Options

**Excel-based Goldens** (default):

- Upload an Excel file with expected values
- See [Data Formats](#data-formats) for schema

**Run-based Goldens**:

- Toggle "Use Golden Runs"
- Enter Golden Run IDs (comma-separated or one per line)
- The tool will fetch these runs and use them as ground truth

#### Comparison Behavior

- **Intersection Mode**: Controls how documents are matched between actual and golden data
  - When enabled, only compares documents present in both datasets
  - Displays skip counts in header for visibility

## Loading Data

### Run Results

Run results are automatically fetched when you configure Run IDs in settings:

1. Enter Run IDs in Settings
2. Click "Save"
3. Watch the status badge in header:
   - 🔵 Blue = Loading (shows progress)
   - 🟢 Green = Success (shows file count)
   - 🔴 Red = Error (hover for details)

**Note**: Results are cached. If you reload the page with the same configuration, data loads from cache instantly.

### Golden Data

#### From Excel or JSON

1. Click "Goldens" button in header
2. Select your Excel file (.xlsx or .xls) or JSON file (.json)
3. Purple badge shows loaded golden field count

**Excel Schema**:

```
Column Name (flexible)     | Description
---------------------------|-----------------------------------
documentKey / filename     | Document identifier
fieldName / field          | Field name
valueType / type           | Data type: string, number, list, json, table
expected / value           | Expected/correct value
```

**JSON Schema**:

The JSON file should contain an array of objects with the same structure:

```json
[
  {
    "documentKey": "invoice_01.pdf",
    "fieldName": "invoice_number",
    "valueType": "string",
    "expected": "INV-2024-001"
  },
  {
    "documentKey": "invoice_01.pdf",
    "fieldName": "total_amount",
    "valueType": "number",
    "expected": 1234.56
  },
  {
    "documentKey": "invoice_01.pdf",
    "fieldName": "line_items",
    "valueType": "table",
    "expected": [{"desc": "Item 1", "amt": 100}]
  }
]
```

**Alternative JSON formats** (also supported):

**Nested Files Format** (recommended for large datasets):
```json
{
  "files": {
    "document1.pdf": {
      "field1": "value1",
      "field2": 123,
      "table_field": [{"col1": "val1"}]
    }
  }
}
```
- Organizes fields by document
- Auto-detects value types
- More readable for large datasets

**Other supported formats:**
- Wrapped in an object: `{ "goldens": [...] }`
- Using field aliases: `docKey`, `document_id`, `filename` for documentKey
- Using field aliases: `field`, `name` for fieldName
- Using field aliases: `type` for valueType
- Using field aliases: `value` for expected

#### From Golden Runs

1. Open Settings (⚙️)
2. Check "Use Golden Runs"
3. Enter Golden Run IDs
4. Save
5. Green badge shows loaded golden file count

### Document Previews

For side-by-side comparison with visual preview:

1. **Folder Import** (default):

   - Click "Docs" button
   - Select folder containing PDFs or images
   - Document names must match your Run result filenames
2. **File Import**:

   - Right-click "Docs" button to toggle mode
   - Click "Docs" button
   - Select multiple PDF/image files

**Document Matching**:

- Tool matches documents by filename
- Green dot (🟢) = preview available
- Red dot (🔴) = no preview found

## Using the Tool

### Interface Layout

```
┌─────────────────────────────────────────────────────────────┐
│ Header: Logo | Status Badges | Docs | Goldens | Tools      │
├─────────────────────────────────────────────────────────────┤
│ Metrics Bar: Accuracy, Automation Rate, TP/FP/FN/TN counts │
├─────────────────────────────────────────────────────────────┤
│ Class Tabs: All Classes | W2 | Paystub | 1099 | etc.       │
├─────────────────────────────────────────────────────────────┤
│ Filters: Document Search | Field Search | Confusion Filter  │
├─────────────────────────────────────────────────────────────┤
│ ┌─────────────────┬───────────────────────────────────────┐ │
│ │ Document List   │ Document Preview / Field Table        │ │
│ │                 │                                       │ │
│ │ - Doc1 🟢      │ [PDF/Image viewer or Fields Table]    │ │
│ │ - Doc2 🟢      │                                       │ │
│ │ - Doc3 🔴      │                                       │ │
│ └─────────────────┴───────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────┘
```

### Metrics Overview

The metrics bar shows key performance indicators:

- **Automation Rate**: Percentage of fields that didn't require manual validation
- **Validated Accuracy**: Accuracy of automated extractions (TP / (TP + FP))
- **Raw Accuracy**: Overall accuracy including validated fields
- **TP/FP/FN/TN**: Confusion matrix breakdown

**Metrics Scope Toggle**:

- **Overall**: Metrics across all documents (default)
- **Document**: Metrics for currently selected document only

### Document Classes

If your run includes document splits/classifications:

- Tabs appear below the metrics bar
- Click a class tab to filter by document type
- Metrics update automatically for selected class
- Document list shows only documents of that class
- Page ranges display for each document split

### Filtering & Search

#### Document Search

- Type in "Document" field to filter by filename
- Filters both document list and field table

#### Field Search

- Type in "Field" field to filter by field name
- Only affects field table

#### Confusion Filter

- **All**: Show all fields
- **TP** (True Positive): Correctly extracted, matches golden
- **FP** (False Positive): Extracted but incorrect
- **FN** (False Negative): Missing from results, present in golden
- **TN** (True Negative): Correctly identified as empty/null

### View Modes

#### Fields View (default)

- Shows field-level comparisons
- One row per field per document
- Color-coded status badges
- Expandable table cells for complex data

#### Records View

- Shows document-level records
- Unified list across all documents
- Useful for paginated exploration
- Click row to navigate to document

### Field Table Features

The comparison table shows:

- **Document**: Document identifier
- **Field**: Field name
- **Type**: Data type (string, number, list, json, table)
- **Status**: Match/Mismatch/Missing/Extra badge
- **Actual**: Value extracted by the run
- **Expected**: Golden/ground truth value
- **Diff**: Difference indicator for tables

**Table Cell Interactions**:

- Click cells to expand/collapse
- Tables shown as expandable structured data
- Color coding:
  - 🟢 Green = Match
  - 🔴 Red = Mismatch
  - 🟡 Yellow = Missing/Extra
  - ⚪ Gray = True Negative

**Pagination**:

- Available when viewing a single document or in Records view
- Select page size: 10, 20, or 40 rows
- Navigation: First, Previous, Next, Last

## Comparison Modes

### Field Configuration (🔧)

Click the wrench icon (🔧) to open field configuration:

#### Ignored Fields

- Select fields to exclude from comparison
- Useful for metadata fields or known issues
- Updates metrics automatically

#### Normalization Options

- **Trim Values**: Remove leading/trailing whitespace (default: enabled)
- **Ignore Whitespace**: Normalize all whitespace to single spaces
- **Ignore Case**: Case-insensitive comparison
- **Ignore Leading Zeros**: Treat "007" and "7" as equal

#### Per-Field Rules

Advanced rules for specific fields:

1. **Pattern**: Field name or glob pattern

   - Example: `date_*` matches all date fields
   - Example: `invoice_table.amount` for table column
2. **Conditions**:

   - When Actual is: empty, null, true, false, any, or custom regex
   - And Expected is: empty, null, true, false, any, or custom regex
3. **Comparator**: equals, regex, or levenshtein (fuzzy)
4. **Treatment**:

   - Treat as Match: Field is considered correct when conditions met
   - Treat as Mismatch: Field is considered incorrect when conditions met

**Example Use Cases**:

- "If actual is empty and expected is 'N/A', treat as match"
- "For SSN field, if actual matches regex `^\d{3}-\d{2}-\d{4}$`, treat as match regardless of expected format"
- "For any field ending in `_date`, use levenshtein with threshold 0.8"

### Table Comparison Settings (📊)

Click the table icon (📊) to configure table comparison:

**How Table Comparison Affects Main Metrics:**

The tool offers two approaches for how table fields contribute to main metrics (TP/FP/FN/TN counts in the header):

#### Granular Metrics (Auto Mode) - **Recommended & Default**

In Auto mode, the comparison mode determines the granularity of metrics:

- **Cell-level mode**: Each cell is counted separately in metrics
  - Example: Table with 50 cells, 45 correct, 3 wrong, 2 missing → contributes **45 TP + 3 FP + 2 FN**
  - Makes tables proportionally weighted by their size
  - Validation failures distributed proportionally across cells

- **Row-level mode**: Each row is counted separately in metrics
  - Example: Table with 10 rows, 7 fully correct, 2 partially wrong, 1 missing → contributes **7 TP + 2 FP + 1 FN**
  - Row-level validation (if available) applied to all cells in that row

- **Whole-table mode**: Each table is one field unit (traditional behavior)
  - Example: Table with 90% accuracy → compares to threshold → **1 TP** or **1 FP**
  - Fastest but least granular

**Benefits of Auto Mode:**
- Accurately reflects data-level accuracy, not just field-level
- Large tables have appropriate weight vs simple fields
- Metrics represent percentage of extracted DATA that's correct
- More meaningful for tables with varying sizes

#### Field-Level Mode (Legacy)

In Field-level mode, all tables are treated as single field units regardless of comparison mode:
- Each table counts as 1 in metrics (TP/FP/FN/TN)
- Accuracy calculated, compared to threshold, binary decision
- Example: 90% accurate table = 1 TP (if threshold ≤ 90%) or 1 FP (if threshold > 90%)

**When to use Field-Level:**
- Backward compatibility with old reports
- Comparing different document types with very different table sizes
- When you want each "field" weighted equally regardless of complexity

#### Configuration

Set in **Table Comparison Settings (📊)**:
- **Auto (Recommended)**: Granular counting based on comparison mode
- **Field-Level (Legacy)**: Traditional field-level counting

This setting persists across sessions.

#### Comparison Mode

**Cell-level** (default):

- Compare each cell individually after matching rows
- Uses row matching strategy to align rows first, then compares cell-by-cell
- Most granular, shows exact mismatches per cell
- Useful for detailed validation where row order may differ
- **Note**: The row matching configuration applies to cell-level comparison too!

**Row-level**:

- Compare entire rows as units after matching
- Uses same row matching strategy as cell-level
- Row considered match only if ALL cells in the row match
- Useful for record-level accuracy

**Whole table**:

- Compare entire table as one field
- Match only if tables are identical (structure and content)
- No row matching performed
- Fastest, least granular

**Important**: For both cell-level and row-level modes, the tool first matches rows between actual and expected tables using the selected strategy, then performs the comparison. This ensures accurate results even when row order differs.

#### Row Matching Strategy

When comparing tables (applies to both cell-level and row-level modes), how should rows be aligned?

**Auto** (default):

- Automatically detect primary keys from table structure
- Falls back to similarity matching if no keys found
- Best for most use cases

**Key-based**:

- Specify key column(s) for matching (e.g., "ID", "Invoice Number")
- Exact match on key values to pair rows
- Best for tables with unique identifiers
- Unmatched rows treated as FP (extra in actual) or FN (missing from actual)

**Similarity-based**:

- Match rows by content similarity across all or selected columns
- Set threshold (0.0 to 1.0) for minimum similarity to consider a match
- Uses greedy matching algorithm (best matches first)
- Best for tables without keys or with variations in key values

#### Per-Column Configuration

For each table field, you can:

- Specify which columns to compare
- Set column-specific comparison rules
- Ignore specific columns

### String Comparison Modes

Configured in Field Configuration (🔧) or globally in Settings:

**Exact Mode** (default):

- Byte-for-byte comparison
- Apply normalization options (trim, case, whitespace)
- Fast and deterministic

**Levenshtein Mode** (fuzzy matching):

- Calculate edit distance
- Set similarity threshold (0.0 to 1.0)
- Useful for OCR errors or variations
- Example: "John Doe" vs "Jon Doe" with threshold 0.9

## Export & Reporting

### Export to Excel

Click the "Export" button (with download icon) to generate comprehensive Excel report.

#### Report Structure

The exported Excel file contains three sheets:

##### 1. Field Metrics Sheet

Columns:

- **Field Name**: Field identifier (or column name if "Columns as Fields" enabled)
- **Automation Rate**: % of fields not requiring manual validation
- **Validated Accuracy**: Accuracy of automated extractions (TP/(TP+FP))
- **Raw Accuracy**: Overall accuracy ((TP+FN)/Total)
- **TP, FP, FN, TN**: Confusion matrix counts
- **Total**: Total occurrences of this field

##### 2. Document Metrics Sheet

Columns:

- **Document Name**: Document identifier
- **Automation Rate**: % automation for this document
- **Validated Accuracy**: Accuracy of automated fields
- **Raw Accuracy**: Overall document accuracy
- **TP, FP, FN, TN**: Confusion matrix counts
- **Total**: Total fields in this document

##### 3. Values Sheet

Detailed value-level comparisons:

- **Document Name**: Which document
- **Field**: Field name
- **Subcolumn Name**: Column name (for tables)
- **Row**: Row number (for tables)
- **Actual Value**: Extracted value
- **Expected Value**: Golden value
- **Mismatch**: Boolean flag
- **Status**: TP/FP/FN/TN

### Columns as Fields Mode

Toggle in Settings to treat each table column as a separate field in metrics:

- **Enabled**: Each column gets its own row in Field Metrics (e.g., "invoice_table.amount", "invoice_table.date")
- **Disabled**: Tables reported as single fields (default)

This setting is persisted and used during export.

## Data Formats

### Excel and JSON Goldens Format

**Flexible Headers/Fields** (tool recognizes these variations):

| Column         | Accepted Names                                             | Type   | Description                                                             |
| -------------- | ---------------------------------------------------------- | ------ | ----------------------------------------------------------------------- |
| Document Key   | `documentKey`, `docKey`, `document_id`, `filename` | String | Document identifier matching run results                                |
| Field Name     | `fieldName`, `field`, `name`                         | String | Exact field name from extraction                                        |
| Value Type     | `valueType`, `type`                                    | String | `string`, `number`, `list`, `json`, `table` (default: string) |
| Expected Value | `expected`, `value`                                    | Any    | The correct/golden value                                                |

**Example Excel**:

```
documentKey    | fieldName       | valueType | expected
---------------|-----------------|-----------|------------------
invoice_01.pdf | invoice_number  | string    | INV-2024-001
invoice_01.pdf | total_amount    | number    | 1234.56
invoice_01.pdf | line_items      | table     | [{"desc":"Item 1","amt":100}]
invoice_02.pdf | vendor_name     | string    | Acme Corp
```

**Example JSON**:

```json
[
  {
    "documentKey": "invoice_01.pdf",
    "fieldName": "invoice_number",
    "valueType": "string",
    "expected": "INV-2024-001"
  },
  {
    "documentKey": "invoice_01.pdf",
    "fieldName": "total_amount",
    "valueType": "number",
    "expected": 1234.56
  },
  {
    "documentKey": "invoice_01.pdf",
    "fieldName": "line_items",
    "valueType": "table",
    "expected": [{"desc": "Item 1", "amt": 100}]
  },
  {
    "documentKey": "invoice_02.pdf",
    "fieldName": "vendor_name",
    "valueType": "string",
    "expected": "Acme Corp"
  }
]
```

**Value Type Handling**:

- **string**: Plain text
- **number**: Parsed as numeric value
- **list**: JSON array or comma-separated string
- **json**: Parsed as JSON object
- **table**: JSON array of objects (rows)

### Instabase API Response Format

The tool expects standard Instabase API v2 responses:

```json
{
  "files": [
    {
      "file_name": "document_01.pdf",
      "output": {
        "fields": {
          "field_name_1": "value",
          "field_name_2": 123,
          "table_field": [
            {"col1": "val1", "col2": "val2"}
          ]
        },
        "confidence_scores": {
          "field_name_1": 0.95
        },
        "validation_results": {
          "field_name_1": true
        }
      }
    }
  ],
  "has_more": false
}
```

## Advanced Features

### Caching System

The tool implements intelligent caching:

- **Run Results**: Cached by configuration fingerprint (base URL + token + run IDs + options)
- **Golden Runs**: Separately cached with own fingerprint
- **Cache Validation**: Automatically invalidates on configuration change
- **Recompute**: Click "Recompute" button to force recalculation without re-fetching

**Cache Storage**: Browser IndexedDB (persists across sessions)

### Document Splits & Classification

If your Instabase run includes document classification:

- Tool automatically detects splits
- Groups pages into documents
- Shows class tabs for filtering
- Displays page ranges per split
- Calculates class-specific metrics

**Split Detection**:

- Looks for `class` or `page_numbers` in API response
- Groups by document + class
- Creates unique split identifiers

### Intersection Mode

When comparing actual vs golden data:

- **Intersection Enabled**: Only compare documents present in both datasets
- **Skip Counts**: Header shows how many documents were skipped
- **Use Case**: Useful when golden data is incomplete or runs have different document sets

### Keyboard Navigation

- Tab through filters and controls
- Use arrow keys in document list
- Enter to select document
- Escape to close modals

### Context Menu Actions

- **Docs Button**: Right-click to toggle between folder and file import mode
- **Table Cells**: Right-click for copy/expand options (future enhancement)

### Field-Level Validation Status

If `includeValidation` is enabled:

- Tool tracks which fields passed/failed validation
- Validation failures count towards automation rate
- Validated fields shown separately in metrics
- Useful for measuring human-in-the-loop workflows

## Troubleshooting

### Data Not Loading

**Symptoms**: Status shows "Loading cache..." indefinitely

**Solutions**:

1. Check browser console for errors
2. Verify API base URL and token in Settings
3. Ensure Run IDs are valid and accessible
4. Clear browser cache and reload
5. Open browser DevTools → Application → IndexedDB → Delete database → Reload

### Mismatched Document Names

**Symptoms**: Documents show red dot (🔴), no preview

**Solutions**:

1. Check document filename conventions
2. Run results use `file_name` from API
3. Document previews match by exact filename
4. Remove page suffixes or splits from document names
5. Tool auto-strips `_pageRange` suffixes (e.g., `doc_1-3` matches `doc`)

### Goldens Not Matching

**Symptoms**: All fields show as Extra or Missing

**Solutions**:

1. Verify document keys in Excel match run result `file_name`
2. Check field names are exact matches (case-sensitive)
3. Enable "Ignore Case" in Field Configuration if needed
4. Use normalization options (trim, whitespace)
5. Check valueType column in Excel

### Table Comparison Issues

**Symptoms**: All table rows show as mismatches

**Solutions**:

1. Open Table Comparison Settings (📊)
2. Try different matching strategies (Auto → Key → Similarity)
3. Verify table structure (array of objects)
4. Check column names match between actual and expected
5. Use cell-level mode for detailed comparison

### Metrics Seem Wrong

**Symptoms**: Unexpected TP/FP/FN/TN counts

**Solutions**:

1. Check filters are not hiding data (set all to "All")
2. Verify Metrics Scope (Overall vs Document)
3. Review ignored fields in Field Configuration
4. Check field rules aren't treating mismatches as matches
5. Click "Recompute" to force recalculation

### Performance Issues

**Symptoms**: Slow loading or UI lag

**Solutions**:

1. Reduce number of runs being compared
2. Enable pagination (automatically enabled for large datasets)
3. Use more specific filters
4. Increase page size to reduce re-renders
5. Close unnecessary browser tabs

### Export Errors

**Symptoms**: Export button doesn't work or file is empty

**Solutions**:

1. Ensure data is loaded (check status badges)
2. Apply filters to reduce export size
3. Check browser allows downloads
4. Try different browser (Chrome/Edge recommended)
5. Check browser console for JavaScript errors

### Authentication Errors

**Symptoms**: "Failed to fetch run results" with 401/403

**Solutions**:

1. Verify token is current and not expired
2. Check token has access to specified Run IDs
3. Ensure base URL includes protocol (https://)
4. Test API access with curl or Postman
5. Contact Instabase admin for token refresh

## Development

### Project Structure

```
src/
├── components/
│   ├── app/              # Application-level components
│   │   ├── SettingsModal.tsx
│   │   ├── FieldConfigModal.tsx
│   │   └── TableCompareSettingsModal.tsx
│   ├── results/          # Results display components
│   │   ├── DocumentPane.tsx
│   │   ├── Metrics.tsx
│   │   ├── RecordsTable.tsx
│   │   ├── GlobalResizableTable.tsx
│   │   └── ResultsTable.tsx
│   └── ui/               # Shadcn UI components
├── lib/                  # Core logic
│   ├── api.ts           # Instabase API client
│   ├── excel.ts         # Excel parsing & export
│   ├── tableCompare.ts  # Table comparison engine
│   ├── splits.ts        # Document split logic
│   ├── types.ts         # TypeScript definitions
│   └── utils.ts         # Utilities
├── store/               # State management (Zustand)
│   ├── config.ts        # Configuration store
│   └── results.ts       # Results & comparison store
└── App.tsx              # Main application
```

### Running Tests

```bash
npm run test
```

### Linting

```bash
npm run lint
```

### Building

```bash
npm run build
```

Output will be in `dist/` directory.

## Technology Stack

- **React 19**: UI framework
- **TypeScript**: Type safety
- **Vite**: Build tool and dev server
- **Tailwind CSS 4**: Styling
- **Shadcn/ui**: Component library
- **XLSX**: Excel parsing and generation
- **Zustand**: State management (implicit via custom hooks)
- **IndexedDB**: Client-side caching via idb-keyval
- **Lucide React**: Icons
- **React Resizable Panels**: Resizable layout

## License

(Add your license information here)

## Support

For issues, questions, or contributions:

- Check the [Troubleshooting](#troubleshooting) section
- Review the [documentation](./docs/)
- Contact your Instabase administrator for API access issues

---

**Version**: 0.0.0
**Last Updated**: October 2025
