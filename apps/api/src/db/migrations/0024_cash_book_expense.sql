-- Cash Book Reduce: is the money a business expense? Reports → Business Day takes only expenses off the net profit.
-- Entries made before this count as expenses.
ALTER TABLE "cash_book_entries" ADD COLUMN "is_expense" boolean DEFAULT true NOT NULL;
