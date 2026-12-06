import { describe, expect, it } from "vitest";
import { parseUnXml, unListDate } from "./un-xml";

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<CONSOLIDATED_LIST dateGenerated="2026-11-30T09:00:02.111-05:00">
<INDIVIDUALS>
<INDIVIDUAL><DATAID>6908555</DATAID><FIRST_NAME>JOHN</FIRST_NAME><SECOND_NAME>EXAMPLE</SECOND_NAME><THIRD_NAME/><REFERENCE_NUMBER>QDi.001</REFERENCE_NUMBER>
<NATIONALITY><VALUE>Afghanistan</VALUE></NATIONALITY>
<INDIVIDUAL_ALIAS><QUALITY>Good</QUALITY><ALIAS_NAME>Johnny Example</ALIAS_NAME></INDIVIDUAL_ALIAS>
<INDIVIDUAL_ALIAS><QUALITY>Low</QUALITY><ALIAS_NAME/></INDIVIDUAL_ALIAS>
<INDIVIDUAL_DATE_OF_BIRTH><TYPE_OF_DATE>EXACT</TYPE_OF_DATE><DATE>1961-08-12</DATE></INDIVIDUAL_DATE_OF_BIRTH>
<INDIVIDUAL_DATE_OF_BIRTH><TYPE_OF_DATE>APPROXIMATELY</TYPE_OF_DATE><YEAR>1962</YEAR></INDIVIDUAL_DATE_OF_BIRTH>
</INDIVIDUAL>
</INDIVIDUALS>
<ENTITIES>
<ENTITY><DATAID>1</DATAID><FIRST_NAME>EXAMPLE TRADING &amp; CO</FIRST_NAME><REFERENCE_NUMBER>KPe.001</REFERENCE_NUMBER><ENTITY_ALIAS><ALIAS_NAME>Ex Trading</ALIAS_NAME></ENTITY_ALIAS></ENTITY>
</ENTITIES>
</CONSOLIDATED_LIST>`;

describe("UN consolidated list", () => {
  it("reads the list date", () => expect(unListDate(XML)).toBe("2026-11-30"));
  it("reads people and entities with aliases, birth dates and nationality", () => {
    const r = parseUnXml(XML);
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ entityType: "person", names: ["JOHN EXAMPLE", "Johnny Example"], birthDates: ["1961-08-12", "1962"], countries: ["AF"], reference: "UN-QDi.001" });
    expect(r[1]).toMatchObject({ entityType: "entity", names: ["EXAMPLE TRADING & CO", "Ex Trading"], reference: "UN-KPe.001" });
  });
});
