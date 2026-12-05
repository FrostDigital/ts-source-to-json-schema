import { describe, it, expect } from "@jest/globals";
import { toJsonSchema, toJsonSchemas } from "../../src/index.js";

// Utility types must compose: Partial/Required/Pick/Omit apply to the *resolved*
// shape of their argument, whether that is an interface, another utility type,
// an alias, an intersection or an interface with `extends`.
// See FrostDigital/flink-framework#163.

const TAG = `
  export interface Tag {
    _id: string;
    trainerId?: string;
    type: "meal" | "mealplan" | "workout";
    label: string;
    sortIndex?: number;
  }
`;

const TAG_TYPE = { type: "string", enum: ["meal", "mealplan", "workout"] };

function defs(source: string) {
  return toJsonSchema(source, { includeSchema: false }).$defs!;
}

describe("Nested utility types", () => {
  describe("Partial around other utility types", () => {
    const expected = {
      type: "object",
      properties: {
        type: TAG_TYPE,
        label: { type: "string" },
        sortIndex: { type: "number" },
      },
    };

    it("Partial<Omit<T, K>> in extends clause drops required", () => {
      const schema = defs(`${TAG}
        export interface A extends Partial<Omit<Tag, "_id" | "trainerId">> {}
      `);
      expect(schema.A).toEqual(expected);
    });

    it("Partial<Omit<T, K>> as type alias drops required", () => {
      const schema = defs(`${TAG}
        export type D = Partial<Omit<Tag, "_id" | "trainerId">>;
      `);
      expect(schema.D).toEqual(expected);
    });

    it("Partial<Pick<T, K>> drops required", () => {
      const schema = defs(`${TAG}
        export interface B extends Partial<Pick<Tag, "type" | "label">> {}
      `);
      expect(schema.B).toEqual({
        type: "object",
        properties: { type: TAG_TYPE, label: { type: "string" } },
      });
    });

    it("Partial<Alias> where the alias is a utility type drops required", () => {
      const schema = defs(`${TAG}
        type TagNoId = Omit<Tag, "_id" | "trainerId">;
        export interface C extends Partial<TagNoId> {}
      `);
      expect(schema.C).toEqual(expected);
    });

    it("Partial<Alias> follows a chain of aliases", () => {
      const schema = defs(`${TAG}
        type TagNoId = Omit<Tag, "_id" | "trainerId">;
        type Again = TagNoId;
        export type C = Partial<Again>;
      `);
      expect(schema.C).toEqual(expected);
    });

    it("Partial of a parenthesized type drops required", () => {
      const schema = defs(`${TAG}
        export type P = Partial<(Omit<Tag, "_id" | "trainerId">)>;
      `);
      expect(schema.P).toEqual(expected);
    });
  });

  describe("Omit / Pick around Partial", () => {
    it("Omit<Partial<T>, K> removes the omitted keys", () => {
      const schema = defs(`${TAG}
        export interface E extends Omit<Partial<Tag>, "_id" | "trainerId"> {}
      `);
      expect(schema.E).toEqual({
        type: "object",
        properties: {
          type: TAG_TYPE,
          label: { type: "string" },
          sortIndex: { type: "number" },
        },
      });
    });

    it("Pick<Partial<T>, K> keeps only the picked keys, all optional", () => {
      const schema = defs(`${TAG}
        export type P = Pick<Partial<Tag>, "_id" | "label">;
      `);
      expect(schema.P).toEqual({
        type: "object",
        properties: { _id: { type: "string" }, label: { type: "string" } },
      });
    });

    it("omitted-then-redefined field only appears in the redefining branch", () => {
      const schema = defs(`
        export interface Workout { _id: string; name: string; exercises: string[]; }
        export interface PutWorkoutReq extends Omit<Partial<Workout>, "exercises"> {
          exercises?: number[];
        }
      `);
      expect(schema.PutWorkoutReq).toEqual({
        allOf: [
          {
            type: "object",
            properties: { _id: { type: "string" }, name: { type: "string" } },
          },
          {
            type: "object",
            properties: { exercises: { type: "array", items: { type: "number" } } },
          },
        ],
      });
    });
  });

  describe("Required around other utility types", () => {
    it("Required<Omit<T, K>> makes every remaining property required", () => {
      const schema = defs(`${TAG}
        export type R = Required<Omit<Tag, "_id">>;
      `);
      expect(schema.R.required).toEqual(["trainerId", "type", "label", "sortIndex"]);
      expect(Object.keys(schema.R.properties!)).toEqual(["trainerId", "type", "label", "sortIndex"]);
    });

    it("Required<Partial<T>> and Partial<Required<T>> apply the outermost modifier", () => {
      const schema = defs(`${TAG}
        export type AllRequired = Required<Partial<Tag>>;
        export type AllOptional = Partial<Required<Tag>>;
      `);
      expect(schema.AllRequired.required).toEqual(["_id", "trainerId", "type", "label", "sortIndex"]);
      expect(schema.AllOptional.required).toBeUndefined();
    });
  });

  describe("Other resolvable shapes", () => {
    it("Partial of an interface with extends includes inherited properties", () => {
      const schema = defs(`
        export interface Base { _id: string; created: number; }
        export interface Child extends Base { name: string; }
        export type P = Partial<Child>;
      `);
      expect(schema.P).toEqual({
        type: "object",
        properties: {
          _id: { type: "string" },
          created: { type: "number" },
          name: { type: "string" },
        },
      });
    });

    it("Omit of an interface with extends can omit inherited properties", () => {
      const schema = defs(`
        export interface Base { _id: string; created: number; }
        export interface Child extends Base { name: string; }
        export type O = Omit<Child, "_id">;
      `);
      expect(schema.O).toEqual({
        type: "object",
        properties: { created: { type: "number" }, name: { type: "string" } },
        required: ["created", "name"],
      });
    });

    it("Partial of an intersection merges and makes everything optional", () => {
      const schema = defs(`${TAG}
        export type P = Partial<Omit<Tag, "_id" | "trainerId" | "sortIndex"> & { extra: boolean }>;
      `);
      expect(schema.P).toEqual({
        type: "object",
        properties: {
          type: TAG_TYPE,
          label: { type: "string" },
          extra: { type: "boolean" },
        },
      });
    });

    it("Partial of a generic instantiation substitutes type arguments", () => {
      const schema = defs(`
        export interface Box<T> { value: T; label: string; }
        export type P = Partial<Box<number>>;
      `);
      expect(schema.P).toEqual({
        type: "object",
        properties: { value: { type: "number" }, label: { type: "string" } },
      });
    });

    it("three levels deep: Required<Pick<Partial<T>, K>>", () => {
      const schema = defs(`${TAG}
        export type X = Required<Pick<Partial<Tag>, "trainerId" | "label">>;
      `);
      expect(schema.X).toEqual({
        type: "object",
        properties: { trainerId: { type: "string" }, label: { type: "string" } },
        required: ["trainerId", "label"],
      });
    });

    it("keeps JSDoc on properties through nested utility types", () => {
      const schema = defs(`
        export interface Model {
          _id: string;
          /** Display name
           * @minLength 1 */
          name: string;
        }
        export type Update = Partial<Omit<Model, "_id">>;
      `);
      expect(schema.Update).toEqual({
        type: "object",
        properties: { name: { type: "string", description: "Display name", minLength: 1 } },
      });
    });
  });

  describe("Fallbacks", () => {
    it("Partial of a union alias falls back to the union", () => {
      const schema = defs(`
        export interface Cat { meow: boolean; }
        export interface Dog { bark: boolean; }
        type Pet = Cat | Dog;
        export type P = Partial<Pet>;
      `);
      expect(schema.P).toEqual({ $ref: "#/$defs/Pet" });
    });

    it("Partial of an unknown type falls back to $ref", () => {
      const schema = toJsonSchema(`export type P = Partial<Missing>;`, {
        includeSchema: false,
        onUnresolvedReferences: "ignore",
      } as any);
      expect(schema.$defs?.P).toEqual({ $ref: "#/$defs/Missing" });
    });

    it("does not loop on a self-extending alias chain", () => {
      const schema = defs(`
        type A = B;
        type B = A;
        export type P = Partial<A>;
      `);
      expect(schema.P).toEqual({ $ref: "#/$defs/A" });
    });
  });

  describe("Batch generation", () => {
    it("toJsonSchemas emits optional-only schema for Partial<Omit<T, K>>", () => {
      const schemas = toJsonSchemas(`${TAG}
        export interface PutTagReq extends Partial<Omit<Tag, "_id" | "trainerId">> {}
      `);
      expect(schemas.PutTagReq.required).toBeUndefined();
      expect(Object.keys(schemas.PutTagReq.properties!)).toEqual(["type", "label", "sortIndex"]);
    });
  });
});
