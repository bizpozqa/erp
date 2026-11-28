export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
export const offsetOf = (page: number, pageSize: number) => (page - 1) * pageSize;
