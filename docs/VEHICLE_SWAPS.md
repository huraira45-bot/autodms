# Open Allocation vehicle swaps

In Vehicle Sales > Vehicle Inventory, an unassigned Open Allocation chassis currently At Dealership has a **Swapped** action. Enter the actual Pakistan swap date/time, attach 1?10 supporting PDF/image files (10 MB each), and optionally enter remarks. Swap date cannot precede arrival or be in the future.

Saving records the swap, documents and user together, changes the chassis and its memo record to Swapped, and removes it from active inventory and availability. The inventory quantity ledger records one outgoing unit. No accounting voucher or GL entry is created, changed or reversed. Assigned/booked, in-transit and delivered vehicles cannot be swapped. Swapped chassis are retained and cannot be edited, deleted or returned to stock through the editor. This action does not create a replacement vehicle.

**Sale Module Reports > Swapped Vehicles** provides date-range and chassis/engine/model/variant searches, supporting-document downloads, full CSV export and A4 landscape printing. It has separate Admin Rights permission `report:vehicle_swaps`; existing Sale Module Reports access also grants the report. Swapping uses existing vehicle inventory management permissions, not report access.

Deploy migration `182_vehicle_swaps.sql` before restarting the updated application. The migration extends status checks and the existing quantity trigger while preserving delivery locks and prior ledger history. No existing vehicle status or financial record is changed by the migration.
