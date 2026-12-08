Task: Implement Column-Wise Sorting Functionality Across Dashboard Modules
1. Analyze the Entire Project
- Review the complete project architecture, including frontend components, tables, data structures, existing sorting/filtering logic, and reusable UI components.
- Identify all relevant tables in the specified dashboard modules.
- Understand the existing table structure, column definitions, data types, and rendering logic before implementing changes.
- Implement the required sorting functionality without affecting any existing functionality, UI structure, responsiveness, filters, search, pagination, or project-related features.
2. Implement Sorting Icons Beside Specified Column Headings

Add a small, visually consistent sorting icon/button beside each specified column heading in the respective tables.

The sorting functionality must follow a three-state toggle mechanism:
1. First Click – Descending to Ascending: Sort the selected column in ascending order.
2. Second Click – Ascending to Descending: Sort the selected column in descending order.
3. Third Click – Reset to Default: Remove the sorting and restore the original/default data order.
After the third click, clicking the icon again should repeat the same three-state cycle.

3. Module-Wise Implementation Requirements

Implement sorting functionality for the following columns:
Dashboard Module	Table Column Headings
Sector	Status, Priority, Physical %, Financial %
Schemes	Status, Priority, Physical %, Financial %
Projects	AA, Revised AA, Agreement, Physical %, Financial (Cr), Financial %
CoS/EoT	Amount, Variation, EOT Days
Management Action	Total, Open, Closed, Progress
Pre-Tender Dashboard	Days in Stage, Delay
Tender Dashboard	Delay

4. Sorting Logic and Data Handling
- Implement appropriate sorting logic according to the data type of each column.
- Numerical columns must be sorted numerically rather than alphabetically.
- Percentage columns must be sorted according to their actual numerical values.
- Financial columns must handle currency values and numeric formatting correctly.
- Text-based columns, such as Status and Priority, must use consistent alphabetical or predefined logical ordering, wherever applicable.
- Handle empty, null, and undefined values without causing errors or unexpected sorting results.
- Ensure sorting works correctly with existing search filters, dropdown filters, and pagination.
- Sorting one column should not unintentionally modify the underlying database records or permanently change the original data.
5. UI/UX and Visual Consistency
- Use small, subtle sorting icons positioned immediately beside the respective column headings.
- Maintain the existing font size, column alignment, spacing, colors, and table structure.
- Clearly indicate the current sorting state using appropriate ascending, descending, and default icons.
- Ensure the icons do not increase column width unnecessarily or disturb the existing table layout.
- Maintain consistent sorting icon design across all specified modules.
- Ensure the sorting controls remain usable on desktop, tablet, and mobile screens.
6. Functional Testing and Regression Checks
- Verify the complete three-click sorting cycle for every specified column.
- Test sorting with different data types, including numbers, percentages, financial values, and text.
- Verify that sorting works correctly alongside existing search, filters, and pagination.
- Confirm that resetting sorting restores the original/default order.
- Check that sorting in one module does not affect the data or sorting state of another module.
- Test all specified modules for UI consistency and responsiveness.
- Ensure no existing functionality, navigation, dashboard features, or project-related operations are broken.
Important Implementation Instructions:
- First analyze the existing codebase and identify the appropriate components and files requiring modifications.
- Prefer reusable sorting logic and components instead of duplicating code across multiple modules.
- Do not unnecessarily rewrite existing table components or change the database schema.
- Do not remove, replace, or modify existing features unrelated to this requirement.
- Preserve the existing theme, styling, layout, and responsiveness of the entire dashboard.
- If any implementation detail is unclear, analyze the existing project behavior before making assumptions.
Expected Outcome: All specified dashboard tables should have functional, three-state column sorting controls with consistent UI, accurate data sorting, and no regression in existing dashboard functionality.