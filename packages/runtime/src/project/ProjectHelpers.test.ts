// Consolidated test suite: http.test, AgentSessionJson.test, T3ProjectFileLoader.test, ProjectMutation.test
import { assert, expect, it } from "@effect/vitest";
import { describe } from "vitest";
import { ServerRuntimeStartupError } from "../serverRuntimeStartup.ts";
import { TranscriptJsonLimitError, createTranscriptJsonReader } from "./AgentSessionJson.ts";
import { projectMutationOperation } from "./ProjectMutation.ts";
import {
  ProjectConflictError,
  ProjectNotEmptyError,
  ProjectNotFoundError,
  ProjectOperationError,
  type ProjectService,
} from "./ProjectService.ts";
import * as T3ProjectFileLoader from "./T3ProjectFileLoader.ts";
import { failProjectMutation } from "./http.ts";
import { CommandId, type Project, ProjectId } from "@caveman-app/protocol";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";

describe("http", () => {
  const projectId = ProjectId.make("project:http-mutation");

  it.effect.each([
    new ProjectNotFoundError({ projectId }),
    new ProjectNotEmptyError({ projectId }),
    new ProjectConflictError({
      projectId,
      workspaceRoot: "/workspace/project",
      conflictingProjectId: ProjectId.make("project:http-mutation-conflict"),
    }),
  ])("maps expected project mutation failures to invalid requests", (cause) =>
    Effect.gen(function* () {
      const error = yield* failProjectMutation(cause).pipe(Effect.flip);

      assert.equal(error._tag, "EnvironmentRequestInvalidError");
      assert.equal(error.code, "invalid_request");
      assert.equal(error.reason, "invalid_command");
    }),
  );

  it.effect.each([
    new ProjectOperationError({
      operation: "dispatch-project-command",
      projectId,
      cause: "database unavailable",
    }),
    new ServerRuntimeStartupError({
      mode: "web",
      host: null,
      port: 0,
      cause: "startup unavailable",
    }),
  ])("keeps operational and startup failures internal", (cause) =>
    Effect.gen(function* () {
      const error = yield* failProjectMutation(cause).pipe(Effect.flip);

      assert.equal(error._tag, "EnvironmentInternalError");
      assert.equal(error.code, "internal_error");
      assert.equal(error.reason, "project_mutation_failed");
    }),
  );
});

describe("AgentSessionJson", () => {
  function read(
    json: string,
    size: number,
    select: (path: ReadonlyArray<string | number | null>) => boolean = () => true,
  ) {
    const reader = createTranscriptJsonReader(() => {}, select);
    for (let offset = 0; offset < json.length; offset += size)
      reader.write(json.slice(offset, offset + size));
    return reader.finish();
  }

  describe("transcript JSON projection", () => {
    it.each([1, 2, 7, 64, 1024])("matches JSON.parse across %i-character boundaries", (size) => {
      for (const text of [
        '{"a":1,"a":2,"b":"before","b":"after"}',
        '{"a":{"x":1},"a":{"y":2},"b":[],"c":{}}',
        '{"a":[null,true,false,1,-2.3e4,"😀\\u0061\\\\\\\"",{},[],[1,2]]}',
        '{"a":"s","a":null,"b":null,"b":"s","c":0,"c":false}',
        '{"__proto__":{"polluted":true},"constructor":1,"__proto__":2}',
      ])
        expect(read(text, size)).toEqual(JSON.parse(text));
    });

    it("projects siblings and array elements without merging repeated parent objects", () => {
      const text =
        '{"message":{"usage":{"input":100},"content":"large"},"message":{"usage":{"output":5},"content":[1,2]},"rows":[{"keep":1,"drop":2},{"keep":3}],"drop":{"keep":4}}';
      const projected = read(text, 1, (path) => {
        if (path[0] === "drop") return false;
        return !path.includes("content") && !path.includes("drop");
      });
      expect(projected).toEqual({
        message: { usage: { output: 5 } },
        rows: [{ keep: 1 }, { keep: 3 }],
      });
    });

    it.each(['{"a":', '{"a":1} trailing', '{"a":1}{"a":2}', '{"a":"bad\\x"}', '{"a":[1,]}'])(
      "rejects malformed input %s",
      (text) => {
        expect(read(text, 1)).toBeUndefined();
      },
    );

    it("retains the import allocation and depth limits", () => {
      const limited = createTranscriptJsonReader(
        () => {
          throw new TranscriptJsonLimitError("budget");
        },
        () => true,
      );
      expect(() => limited.write('{"a":1}')).toThrow(TranscriptJsonLimitError);
      expect(() => read("[".repeat(129) + "0" + "]".repeat(129), 10)).toThrow(
        TranscriptJsonLimitError,
      );
    });
  });
});

describe("T3ProjectFileLoader", () => {
  const layerTest = Layer.empty.pipe(
    Layer.provideMerge(T3ProjectFileLoader.layer),
    Layer.provideMerge(NodeServices.layer),
  );

  const makeTempDir = Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    return yield* fileSystem.makeTempDirectoryScoped({
      prefix: "t3code-project-file-",
    });
  });

  const writeProjectFile = Effect.fn("writeProjectFile")(function* (cwd: string, contents: string) {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fileSystem.writeFileString(path.join(cwd, "t3.json"), contents).pipe(Effect.orDie);
  });

  it.layer(layerTest)("T3ProjectFileLoader", (it) => {
    describe("load", () => {
      it.effect("loads and decodes a valid t3.json", () =>
        Effect.gen(function* () {
          const loader = yield* T3ProjectFileLoader.T3ProjectFileLoader;
          const cwd = yield* makeTempDir;
          yield* writeProjectFile(
            cwd,
            `{
            // JSONC is tolerated
            "iconPath": "assets/logo.svg",
            "scripts": [{ "name": "Dev", "command": "pnpm dev" }],
          }`,
          );

          const loaded = yield* loader.load(cwd);

          expect(Option.isSome(loaded)).toBe(true);
          if (Option.isSome(loaded)) {
            expect(loaded.value.iconPath).toBe("assets/logo.svg");
            expect(loaded.value.scripts).toEqual([{ name: "Dev", command: "pnpm dev" }]);
          }
        }),
      );

      it.effect("returns none when t3.json is missing", () =>
        Effect.gen(function* () {
          const loader = yield* T3ProjectFileLoader.T3ProjectFileLoader;
          const cwd = yield* makeTempDir;

          const loaded = yield* loader.load(cwd);

          expect(Option.isNone(loaded)).toBe(true);
        }),
      );

      it.effect("returns none for malformed JSON without failing", () =>
        Effect.gen(function* () {
          const loader = yield* T3ProjectFileLoader.T3ProjectFileLoader;
          const cwd = yield* makeTempDir;
          yield* writeProjectFile(cwd, "{ not json");

          const loaded = yield* loader.load(cwd);

          expect(Option.isNone(loaded)).toBe(true);
        }),
      );

      it.effect("returns none for schema-invalid files without failing", () =>
        Effect.gen(function* () {
          const loader = yield* T3ProjectFileLoader.T3ProjectFileLoader;
          const cwd = yield* makeTempDir;
          yield* writeProjectFile(cwd, '{ "scripts": [{ "name": "Dev" }] }');

          const loaded = yield* loader.load(cwd);

          expect(Option.isNone(loaded)).toBe(true);
        }),
      );
    });
  });
});

describe("ProjectMutation", () => {
  const projectId = ProjectId.make("project:mutation-mapping");
  const project = {
    id: projectId,
    title: "Mapping",
    workspaceRoot: "/work/mapping",
    repositoryIdentity: null,
    faviconPath: null,
    projectIcon: null,
    defaultModelSelection: null,
    defaultThreadEnvMode: null,
    autoPull: false,
    scripts: [],
    createdAt: "2026-09-05T00:00:00.000Z",
    updatedAt: "2026-09-05T00:00:00.000Z",
    deletedAt: null,
  } satisfies Project;

  it.effect("preserves every project mutation field", () =>
    Effect.gen(function* () {
      const calls = yield* Ref.make<ReadonlyArray<unknown>>([]);
      const projects: Pick<ProjectService["Service"], "create" | "delete" | "update"> = {
        create: (input) =>
          Ref.update(calls, (entries) => [...entries, input]).pipe(Effect.as(project)),
        update: (input) =>
          Ref.update(calls, (entries) => [...entries, input]).pipe(Effect.as(project)),
        delete: (input) =>
          Ref.update(calls, (entries) => [...entries, input]).pipe(Effect.as(project)),
      };

      yield* projectMutationOperation(projects, {
        type: "project.create",
        commandId: CommandId.make("command:create"),
        projectId,
        title: "Created",
        workspaceRoot: "/work/created",
        createWorkspaceRootIfMissing: true,
        defaultModelSelection: null,
        scripts: [],
      });
      yield* projectMutationOperation(projects, {
        type: "project.update",
        commandId: CommandId.make("command:update"),
        projectId,
        title: "Updated",
        workspaceRoot: "/work/updated",
        defaultModelSelection: null,
        autoPull: false,
        projectIcon: null,
        faviconPath: null,
        defaultThreadEnvMode: null,
        scripts: [],
      });
      yield* projectMutationOperation(projects, {
        type: "project.delete",
        commandId: CommandId.make("command:delete"),
        projectId,
        force: true,
      });

      assert.deepEqual(yield* Ref.get(calls), [
        {
          commandId: "command:create",
          projectId,
          title: "Created",
          workspaceRoot: "/work/created",
          createWorkspaceRootIfMissing: true,
          defaultModelSelection: null,
          scripts: [],
        },
        {
          commandId: "command:update",
          projectId,
          title: "Updated",
          workspaceRoot: "/work/updated",
          defaultModelSelection: null,
          autoPull: false,
          projectIcon: null,
          faviconPath: null,
          defaultThreadEnvMode: null,
          scripts: [],
        },
        { commandId: "command:delete", projectId, force: true },
      ]);
    }),
  );
});
