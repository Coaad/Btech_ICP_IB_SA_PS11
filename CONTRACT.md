Munim AI MVP.

Base path /api/v1. Auth: Authorization: Bearer <jwt>. Every query is scoped to the authenticated ownerId.
Success: {success:true,data,message}. Error: {success:false,error:{code,message}}.
Money = integer paise. Ledger is append-only; undo = REVERSAL entry linked by reversesEntryId.
Directions: ADD_CREDIT/PAYMENT_MADE = +1 (lena), PAYMENT_RECEIVED/ADD_DEBIT = -1 (dena).
