/** Client import file format (CSV / XLSX): the columns, what they mean and the template. Read by parseBackBook. */

export const MAX_CLIENT_ROWS = 50_000;

export interface ClientColumn { name: string; required: string; format: string; example: string; en: string }
export const CLIENT_COLUMNS: ClientColumn[] = [
  { name: "type", required: "yes", format: "person | company", example: "person", en: "A private person or a company." },
  { name: "first_names", required: "person", format: "text", example: "Jonas", en: "First names of a person." },
  { name: "last_name", required: "person", format: "text", example: "Petraitis", en: "Last name of a person." },
  { name: "name", required: "company", format: "text", example: "", en: "Company name. For a person, leave empty: first and last names are used." },
  { name: "birth_date", required: "no", format: "YYYY-MM-DD", example: "1980-04-12", en: "Date of birth of a person." },
  { name: "nationalities", required: "no", format: "country codes or names, separated by |", example: "LT|DE", en: "All nationalities of a person." },
  { name: "residence_country", required: "no", format: "country code or name", example: "LT", en: "Country where the person lives." },
  { name: "address", required: "no", format: "text", example: "Gedimino pr. 1, Vilnius", en: "Home address, or the company's registered address." },
  { name: "registration_number", required: "no", format: "text", example: "", en: "Company registration number." },
  { name: "country", required: "no", format: "country code or name", example: "", en: "Country where the company is registered." },
  { name: "email", required: "no", format: "email", example: "jonas@example.com", en: "Used to send the client the verification link to update their details." },
  { name: "purpose", required: "no", format: "text", example: "Purchase of an apartment", en: "What the client uses our services for." },
  { name: "last_cdd_date", required: "no", format: "YYYY-MM-DD", example: "2023-06-01", en: "When the client's checks were last done." },
  { name: "pep", required: "no", format: "yes | no", example: "no", en: "Is the client a politically exposed person?" },
  { name: "documents", required: "no", format: "id | address | extract | bo | sof, separated by |", example: "id|address", en: "Documents you already hold: id = identity document, address = proof of address, extract = company register extract, bo = owners identified, sof = source of funds." },
];
export const CLIENT_HEADERS = CLIENT_COLUMNS.map((c) => c.name);

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
export const CLIENT_CSV_TEMPLATE = [CLIENT_HEADERS.join(","), CLIENT_COLUMNS.map((c) => csvCell(c.example)).join(",")].join("\n") + "\n";
