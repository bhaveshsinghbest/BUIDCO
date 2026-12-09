

Task 0 – Complete project analysis and QA preparation
Act as a Senior QA Automation Engineer, Software Test Architect, and Full-Stack Developer. First, thoroughly analyze the entire BUIDCo Dashboard project, including the frontend, backend, APIs, PostgreSQL database, authentication, authorization, all modules, business logic, existing test scripts, dependencies, and deployment configuration.

Verify the actual implementation before making assumptions.

Your tasks:
1. Create a complete inventory of all modules, pages, components, APIs, database tables, user roles, workflows, calculations, and integrations.
2. Identify the existing testing frameworks and tools. Check whether Vitest/Jest, React Testing Library, Playwright, Supertest, Postman/Newman, k6/JMeter, ESLint, and security scanners are already configured.
3. Identify missing testing infrastructure and recommend suitable tools based on the existing architecture.
4. Create a master QA test plan covering all 30 testing categories, with unique test IDs, test scenarios, preconditions, execution steps, expected results, and severity.
5. Map every test case to its relevant module and requirement. Do not skip any module or feature.
6. Identify which tests can be automated and which require manual verification or authorized external auditors.
7. Create a separate QA testing folder and organize test scripts, configuration, test data, reports, screenshots, and logs without disrupting the existing project structure.
IMPORTANT INSTRUCTIONS:
- Do not modify existing business logic or UI functionality during this preparation phase.
- Do not delete or overwrite existing tests.
- Do not use production credentials or real government data.
- Use isolated test data and a local/staging environment.
- Do not claim that a test passed unless it was actually executed.
- Identify missing requirements and ask for clarification instead of making assumptions.
First provide the complete project analysis, proposed testing architecture, test coverage matrix, missing tools, and execution plan. Wait for approval before implementing major changes.

8. # GLOBAL INSTRUCTION – BUG DETECTION, FIXING AND REGRESSION PROTECTION (MANDATORY FOR ALL TASKS)

Actively identify, investigate, reproduce, and resolve any bugs, errors, defects, broken functionality, or unexpected behaviour discovered during project analysis, testing, security assessment, performance testing, UI testing, exploratory testing, UAT preparation, and final QA auditing.

**Whenever a bug or error is discovered:**

1. **Identify and Reproduce:** Document the issue, affected module/component/API, steps to reproduce, expected behaviour, and actual behaviour.
2. **Analyze Root Cause:** Investigate the underlying cause before modifying any code. Do not apply temporary workarounds without understanding the problem.
3. **Implement a Safe Fix:** Fix confirmed defects in the relevant frontend, backend, API, database integration, or configuration wherever authorized.
4. **Protect Existing Functionality:** Ensure that fixing one issue does not break, modify, or negatively affect any other existing functionality, business logic, UI design, responsiveness, module, API, workflow, calculation, database operation, or user permission.
5. **Run Regression Tests:** After every approved fix, execute the relevant unit, integration, functional, and regression tests for the affected functionality and dependent modules.
6. **Verify the Fix:** Reproduce the original scenario and confirm that the issue is resolved. Record actual execution results and supporting evidence.
7. **Maintain Defect Records:** Maintain a defect register containing defect ID, description, root cause, severity, affected files/modules, fix implemented, test results, and retest status.
8. **Handle High-Risk Changes Carefully:** If a fix could affect existing business rules, financial calculations, database structure, authentication, authorization, or production configuration, document the proposed change and obtain approval before implementation.
9. **Preserve Existing Project Structure:** Do not unnecessarily rewrite, refactor, delete, or overwrite existing code, configurations, test scripts, or working components.
10. **Report Unresolved Issues:** If a defect cannot be safely fixed, requires clarification, or needs external authorization, document it as Blocked or Pending rather than silently ignoring it.

**NON-NEGOTIABLE RULE:** The objective is not just to identify bugs but also to fix confirmed and authorized defects and verify that the fixes work without introducing new issues. Existing functionality must remain intact throughout the entire QA process.

Do not claim a bug is fixed unless the relevant test has actually been executed successfully. Maintain a clear distinction between identified, fixed, retested, unresolved, and blocked defects.

This global instruction applies to every task from Task 0 through Task 7.




Task 1 – Functional and application testing
12 testing categories
Covers unit, integration, functional, system, E2E, smoke, sanity, regression, API, database, data validation/reporting and error handling.
Act as a Senior QA Automation Engineer. Implement and execute comprehensive functional and application testing for the entire BUIDCo Dashboard.

Cover the following 12 testing categories:
1. Unit Testing – Test individual React components, hooks, utility functions, backend functions, validations, calculations, and business logic.
2. Integration Testing – Verify React frontend, Express backend, APIs, PostgreSQL queries, and inter-module communication.
3. Functional Testing – Test every button, form, dropdown, search, filter, sorting, pagination, navigation link, modal, dialog, and user action.
4. System Testing – Verify the entire application and all workflows as one integrated system.
5. End-to-End Testing – Test complete user journeys from login to module navigation, project updates, report generation, and logout.
6. Smoke Testing – Verify critical application functionality after every new build.
7. Sanity Testing – Verify targeted bug fixes and related functionality.
8. Regression Testing – Ensure new changes do not break existing functionality.
9. API Testing – Test every API endpoint, HTTP method, status code, request parameters, response structure, authentication, validation, and error handling.
10. Database Testing – Verify CRUD operations, PostgreSQL constraints, relationships, transactions, migrations, and data consistency.
11. Data Validation and Reports Testing – Verify all dashboard KPIs, charts, totals, date filters, calculations, PDF exports, and Excel exports against database records.
12. Error Handling Testing – Test invalid inputs, missing fields, duplicate records, API failures, network disconnections, database failures, timeouts, and unexpected errors.
MODULE COVERAGE:
- Overview
- Projects / MD Portfolio
- Tender Dashboard
- Pre-Tender Dashboard
- Funds & UC
- CoS / EoT
- O&M
- PBG
- Audit Trail
- User Management
- Reports and exports
- All other modules discovered during project analysis.
For every module:
- Test every available functionality.
- Verify data creation, editing, viewing, and deletion wherever permitted.
- Verify calculations and database consistency.
- Verify filters, sorting, pagination, navigation, back buttons, and dialogs.
- Test empty states, loading states, success messages, and error messages.
- Verify that existing functionality remains unaffected.
AUTOMATION REQUIREMENTS:
Use the existing testing framework where possible. Otherwise, configure suitable tools such as Vitest/Jest, React Testing Library, Playwright, Supertest, and Postman/Newman.

Create automated test scripts and execute them. Record passed, failed, blocked, and skipped tests separately.

When defects are discovered, document the issue, reproduce it, identify its root cause, and propose a safe fix. Do not silently change business logic.

After approved fixes, rerun the failed tests and the relevant regression suite.

Generate a detailed functional testing report with test IDs, module names, steps, expected results, actual results, status, screenshots/logs, and defect references.

Do not mark unexecuted tests as passed.




Task 2 – Security testing
Critical before government deployment
Covers security testing, authentication, RBAC, vulnerability assessment, VAPT preparation, API security, session security and data protection.
Act as a Senior Application Security Engineer specializing in government web applications. Perform a comprehensive security assessment of the BUIDCo Dashboard.

Analyze and test the following:
1. Authentication Testing:
   - Login and logout.
   - Invalid credentials.
   - Password validation and storage.
   - Session expiry.
   - Unauthorized access.
   - Account and session handling.
2. Authorization and RBAC Testing:
   - Admin permissions.
   - User permissions.
   - Viewer/read-only permissions.
   - Any district/project-level roles actually implemented.
   - Direct URL access.
   - Direct API access.
   - Unauthorized create, update, and delete operations.
   - Privilege escalation and object-level access control.
3. Vulnerability Assessment:
   - SQL injection.
   - Cross-Site Scripting (XSS).
   - Cross-Site Request Forgery (CSRF).
   - Broken access control.
   - Security misconfiguration.
   - Sensitive information exposure.
   - Insecure dependencies.
   - Exposed environment variables and secrets.
   - Unsafe file uploads, if supported.
   - Insecure HTTP headers and cookie settings.
4. API Security Testing:
   - Missing or invalid authentication tokens.
   - Unauthorized endpoint access.
   - Request manipulation.
   - Excessive data exposure.
   - Input validation.
   - Rate limiting, where required.
   - Insecure object-level authorization.
5. Session and Data Security:
   - Secure cookies.
   - HTTPS enforcement.
   - Session management.
   - Password and sensitive data protection.
   - Logging of sensitive information.
   - Secret management.
6. OWASP Top 10:
   Map relevant findings against the current applicable OWASP Top 10 guidance.
7. Security Audit Preparation:
   - Identify security weaknesses.
   - Review frontend and backend dependencies.
   - Review authentication and authorization implementation.
   - Review server and database configurations.
   - Generate a vulnerability report with severity and remediation recommendations.
TOOLS:
Use suitable tools such as OWASP ZAP, dependency auditing, static code analysis, and authorized security scanners.

STRICT SAFETY REQUIREMENTS:
- Only test local or explicitly authorized staging environments.
- Never attack production or third-party systems.
- Do not perform destructive exploitation, data extraction, denial-of-service testing, or unauthorized privilege escalation.
- Do not expose real credentials or government records.
- Do not change security controls just to make tests pass.
- VAPT requiring independent authorization must be reported as pending until performed by an approved auditor.
Classify findings as Critical, High, Medium, or Low.

Provide evidence, affected endpoints/files, reproduction steps, impact, recommended fixes, and retest results.

Do not claim the application is secure merely because automated scans report no findings.




Task 3 – Performance, load and scalability testing
5 testing categories
Act as a Senior Performance Testing Engineer. Perform comprehensive performance and scalability testing of the BUIDCo Dashboard.

Cover these five testing categories:
1. Performance Testing:
   - Initial application loading.
   - Dashboard rendering.
   - API response time.
   - Database query execution time.
   - Chart and table rendering.
   - Search and filtering speed.
   - Report generation time.
   - Frontend resource consumption.
2. Load Testing:
   Simulate concurrent users representing departmental administrators, district officers, project users, and viewers, based on the actual role model.
   Test realistic scenarios with increasing concurrent users, such as 10, 25, 50, 100, and higher levels only where the staging environment can safely support them.
3. Stress Testing:
   Gradually increase the workload beyond the agreed normal capacity. Identify bottlenecks, failures, timeouts, and recovery behaviour.
4. Scalability Testing:
   Evaluate how the application behaves when the number of projects, tender records, users, database records, and reports increases.
5. Endurance / Soak Testing:
   Run sustained workloads for several hours to identify memory leaks, database connection exhaustion, performance degradation, and application instability.
IMPLEMENTATION:
- Inspect existing infrastructure before choosing test parameters.
- Use Apache JMeter or k6 where appropriate.
- Use representative synthetic test data.
- Monitor CPU, RAM, database connections, API latency, error rates, and throughput.
- Record p50, p95 and p99 response times where applicable.
- Identify slow database queries and unnecessary frontend rendering.
- Establish measurable performance targets with the project owner before declaring success.
IMPORTANT:
Run load and stress tests only on an isolated local/staging environment with authorization. Never overload the production government server.

Generate a performance testing report containing workload, concurrent users, duration, response times, error rates, resource utilization, bottlenecks, and recommendations.

Do not invent performance results or claim success without actual execution.




Task 4 – UI, browser, responsive, usability and accessibility testing
5 testing categories
Act as a Senior UI/UX QA Engineer. Perform complete visual, browser compatibility, responsive, usability, and accessibility testing across the BUIDCo Dashboard.

Cover:
1. Compatibility Testing:
   - Google Chrome.
   - Microsoft Edge.
   - Mozilla Firefox.
   - Supported browser versions.
   - Browser-specific rendering and JavaScript errors.
2. Responsive Testing:
   - Desktop.
   - Laptop.
   - Tablet.
   - Mobile.
   - Different viewport dimensions and zoom levels.
3. Usability Testing:
   - Sidebar navigation.
   - Overview navigation.
   - Back buttons.
   - Project detail dialogs.
   - Forms and data-entry workflows.
   - Search, filters, sorting and pagination.
   - Charts and dashboard cards.
   - Clear error and success messages.
   - Ease of use for departmental officers.
4. Accessibility Testing:
   - Keyboard navigation.
   - Tab order.
   - Visible focus indicators.
   - Screen reader compatibility.
   - Accessible form labels.
   - Colour contrast.
   - Alternative text.
   - Semantic HTML.
   - WCAG and applicable GIGW requirements.
5. UI Testing:
   - Font size and typography.
   - Button alignment and consistency.
   - Icon visibility.
   - Table layouts.
   - Dialog and modal alignment.
   - Sidebar consistency.
   - Card and chart layouts.
   - Spacing, padding, and margins.
   - Loading indicators.
   - Empty states.
   - Horizontal and vertical scrolling.
IMPORTANT:
- Compare existing module designs to identify unintended inconsistencies.
- Preserve the established dashboard theme, styling, and responsive behaviour.
- Test all project detail dialogs and navigation paths.
- Check for overlapping elements, clipped text, hidden buttons, and broken layouts.
- Do not redesign the dashboard or modify existing UI functionality just to resolve visual test failures.
Use Playwright, browser developer tools, Lighthouse, and axe where appropriate.

Generate screenshots for failed visual checks and provide a module-wise UI and compatibility report.




Task 5 – Dashboard-specific testing and exploratory testing
4 testing categories
Act as a Senior QA Engineer specializing in MIS, government project monitoring, tender management, and financial dashboards.

Perform dashboard-specific testing and exploratory testing across the entire BUIDCo application.

Cover the following four categories:
1. Role-Based Access Control Testing:
   - Verify Admin, User, Viewer, and all other implemented roles.
   - Verify permitted and restricted modules.
   - Verify read-only and editing permissions.
   - Verify that restricted buttons and actions cannot be accessed through direct API requests.
   - Verify unauthorized users cannot modify financial or tender records.
2. Localization Testing:
   - English and Hindi labels.
   - Hindi text rendering.
   - Devanagari search behaviour, if implemented.
   - Date formats.
   - Currency and number formats.
   - Text wrapping and alignment.
   - Hindi/English switching, if available.
3. UI and Business Data Validation:
   - AA Amount.
   - Agreement Amount.
   - Physical Progress.
   - Financial Progress.
   - Project status.
   - Expected completion dates.
   - Tender stages.
   - Delay calculations.
   - Grant received.
   - Expenditure incurred.
   - Closing balance.
   - UC overdue.
   - CoS/EoT cost variations.
   - PBG and insurance expiry alerts.
   - Dashboard KPI totals and reports.
   Cross-check calculations with approved business rules and PostgreSQL records. Never assume a formula without verifying the applicable project requirements.
4. Exploratory Testing:
   - Explore every module without relying only on predefined test cases.
   - Try unusual navigation sequences.
   - Open and close dialogs repeatedly.
   - Switch between modules.
   - Apply multiple filters.
   - Enter boundary and invalid values.
   - Refresh pages during workflows.
   - Test browser back and forward navigation.
   - Check unexpected application states.
   - Identify UI freezes, data inconsistencies, and broken workflows.
Create a role-permission matrix, localization checklist, financial calculation validation sheet, and exploratory testing report.

For each issue, record steps to reproduce, expected behaviour, actual behaviour, severity, and evidence.

Do not modify approved business formulas or real project records during testing.




Task 6 – UAT and final deployment-readiness testing
4 testing categories
Act as a Senior QA Lead responsible for final pre-production approval of the BUIDCo Dashboard.

Perform the following four testing categories:
1. User Acceptance Testing (UAT):
   - Prepare realistic departmental workflows.
   - Validate project monitoring.
   - Validate tender tracking.
   - Validate financial monitoring.
   - Validate Funds & UC.
   - Validate CoS/EoT.
   - Validate PBG and insurance tracking.
   - Validate reports and dashboard KPIs.
   - Validate role-specific access.
   - Prepare expected results for each scenario.
   Generate a UAT document for authorized BUIDCo/UDHD representatives. Record their approval, rejection, observations, and pending issues. Do not simulate or claim stakeholder approval.
2. Deployment and Configuration Testing:
   - Verify production build.
   - Verify frontend and backend configuration.
   - Verify environment variables.
   - Verify database connectivity.
   - Verify PostgreSQL migrations.
   - Verify HTTPS and security headers.
   - Verify CORS and allowed origins.
   - Verify logging and error handling.
   - Verify server configuration.
   - Verify that staging and production configurations are consistent with their intended differences.
   - Verify that no development secrets or source maps are unintentionally exposed.
   Test the actual target hosting configuration. Do not assume AWS if the approved deployment target is a government/NIC server.
3. Backup and Recovery Testing:
   - Verify database backup configuration.
   - Create a backup using an approved test procedure.
   - Verify backup integrity.
   - Restore the backup into a separate disposable test database.
   - Validate restored tables and records.
   - Verify application connectivity to the restored test database.
   - Document recovery procedures and measured recovery time.
   - Record RPO and RTO against approved requirements.
   Never overwrite the live database or perform a destructive recovery exercise on production.
4. Interoperability Testing:
   - Identify all external APIs and integrated systems.
   - Validate request and response formats.
   - Validate authentication and authorization.
   - Validate data exchange.
   - Validate failure and timeout handling.
   - Validate compatibility with approved external government systems, if applicable.
   - If no external integration exists, mark the test Not Applicable with evidence.
FINAL OUTPUT:
Prepare a deployment-readiness report with:
- Test case ID.
- Testing category.
- Module.
- Expected result.
- Actual result.
- Pass/Fail/Blocked/Not Run/Not Applicable.
- Defect severity.
- Evidence.
- Retest status.
- Final remarks.
Do not deploy the application or change production configuration. This is a pre-deployment verification exercise only.




Task 7 – Final QA audit, defect fixing and release approval
This is the final prompt. Run it only after executing Prompts 1–6.
Act as the Principal QA Engineer and Release Manager. Perform a final audit of the complete BUIDCo Dashboard testing process.

Review all 30 testing categories and verify that no test category, module, critical workflow, API, user role, or required test scenario has been omitted.

TASKS:
1. Review the complete master test case register.
2. Check that all planned test cases have an actual execution status.
3. Identify tests marked Not Run, Blocked, Failed, or Not Applicable.
4. Verify that test results have supporting logs, screenshots, API responses, database verification, or other appropriate evidence.
5. Review all discovered defects and classify them as Critical, High, Medium, or Low.
6. Identify the root cause of each unresolved defect.
7. Prepare a prioritized defect-fixing plan.
8. Fix approved defects without breaking existing functionality.
9. Run the affected tests again after every fix.
10. Run the complete regression suite after the final fixes.
11. Verify that all critical financial calculations and role permissions are correct.
12. Review the security assessment and any outstanding VAPT requirements.
13. Review UAT approval and deployment prerequisites.
14. Prepare the final QA sign-off report.
FINAL REPORT STRUCTURE:

A. Executive Summary
B. Project and Environment Details
C. Total Testing Categories: 30
D. Test Cases Planned
E. Test Cases Executed
F. Passed Test Cases
G. Failed Test Cases
H. Blocked Test Cases
I. Not Run Test Cases
J. Not Applicable Test Cases
K. Module-wise Testing Results
L. Security Findings
M. Performance and Load Testing Results
N. Data Validation Results
O. Defect Register
P. Retesting and Regression Results
Q. Pending External Audit / UAT Approvals
R. Final Deployment Recommendation

RELEASE DECISION:
- PASS: All mandatory release criteria are satisfied with supporting evidence.
- CONDITIONAL PASS: Only formally accepted, non-blocking issues remain, and required approvals are documented.
- FAIL: Critical defects, unresolved unacceptable security risks, data integrity issues, or mandatory release requirements remain unmet.
Never mark the application as deployment-ready based only on successful build or compilation.

Do not invent results, hide failures, or treat unexecuted tests as passed. Do not deploy to production. Provide the final report and wait for authorized release approval.



