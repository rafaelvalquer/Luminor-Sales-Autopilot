import { describe, expect, it } from "vitest";
import { parseCsv } from "../../src/core/csv.js";

describe("parser CSV", () => {
  it("lê separador ; com BOM e campos vazios", () => {
    const rows = parseCsv("\uFEFFid;empresa;cidade\nL0001;Padaria A;Campinas\nL0002;Barbearia B;");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({ id: "L0001", empresa: "Padaria A", cidade: "Campinas" });
    expect(rows[1]).toEqual({ id: "L0002", empresa: "Barbearia B", cidade: "" });
  });

  it("respeita aspas, separador e quebras de linha dentro do campo", () => {
    const rows = parseCsv('id;descricao\n1;"Texto; com separador"\n2;"linha 1\nlinha 2"');
    expect(rows[0]?.descricao).toBe("Texto; com separador");
    expect(rows[1]?.descricao).toBe("linha 1\nlinha 2");
  });

  it("interpreta aspas duplicadas", () => {
    const rows = parseCsv('id;frase\n1;"Ele disse ""oi"""');
    expect(rows[0]?.frase).toBe('Ele disse "oi"');
  });

  it("ignora linhas vazias e suporta outro separador", () => {
    const rows = parseCsv("a,b\n1,2\n\n", ",");
    expect(rows).toEqual([{ a: "1", b: "2" }]);
  });
});
