1. Analyze All Tables: Review pagination implementation across every module and table in the BUIDCo Dashboard, not just the Projects module. Identify inconsistencies in page numbering, record counts, page size, and data fetching.

2. Fix Projects Table Pagination: Currently, the first page displays records numbered 1–50, but the second page restarts numbering from 1–47. Correct it so that:
- Page 1: 1–50
- Page 2: 51–97 (if 47 records remain)
- Subsequent pages continue sequentially without duplication or skipped records.
3. Verify Pagination Across All Modules: Check all tables, including:
- Overview
- Projects / MD Portfolio
- Tender Dashboard
- Pre-Tender Dashboard
- Funds & UC
- CoS / EoT
- O&M
- PBG
- User Management
- Audit Trail
- All other tables identified during project analysis.
4. Validate Pagination Behaviour: Ensure that:
- Next, Previous, First and Last buttons work correctly.
- Serial numbers continue sequentially across pages.
- Total record counts are accurate.
- No records are duplicated or skipped.
- Page-size changes work correctly.
- Search, filters and sorting work correctly across all pages.
- Pagination resets appropriately when search criteria or filters change.
- Empty states and last-page behaviour are handled correctly.
- Server-side and client-side pagination work according to the existing architecture.
5. Maintain Existing Functionality: Preserve existing table designs, column filters, sorting, search, responsiveness, UI styling, and business logic.

6. Testing and Regression: Execute pagination tests for every table, including boundary cases, different page sizes, filtered results, and datasets with incomplete final pages. Fix any confirmed defects and rerun relevant regression tests.