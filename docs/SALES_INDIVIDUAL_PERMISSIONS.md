# Individual Vehicle Sales permissions

Go to Admin > Role Permissions, select a role and enable **Vehicle Sales only**. Use **Find form or report** to narrow the list. The Individual Forms section has View, Insert, Edit and Delete controls for each of the 19 Sales forms. Select View to open a form. Each of the 20 Sales reports has its own Access checkbox. Save the role. Users refresh their browser to update menus; the server refreshes permissions on each request.

Existing roles continue using their saved permissions until an administrator saves the role. When opened for review, their existing Sales access is expanded into explicit form/action and report selections. Saving preserves the selected rights and activates individual access. Legacy Sales bundles cannot override an unchecked form, action or report. Clearing all Sales selections leaves Sales access disabled. Other modules remain unchanged.

Financial settlement, pricing and approval workflows still require their existing authorities in addition to the relevant form action. Main Administrator-only controls, including booking dates, month locks and closed-booking cancellation, remain restricted. Uploaded document deletion follows Delete access as well as month/permanent locks. Inventory swaps and restoration require Inventory Edit. Report access alone never grants writes.

Read-only model/variant, executive and employee pickers are available to forms/reports that need them; they do not grant access to edit the catalogue or HR records. Unknown Sales routes deny individual-mode users until explicitly mapped. Menus, direct links and server routes enforce the selections.

No database migration or automatic live-role changes are required. The shared catalogue is `Software/shared/salesAccess.json`; policy and legacy-to-individual conversion live in `Software/services/salesPagePermissions.js`. The internal `sales_individual_access` marker remains saved even if every Sales checkbox is cleared.
