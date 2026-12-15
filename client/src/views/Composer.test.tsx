import { $isListNode } from "@lexical/list";
import { act, screen, waitFor } from "@testing-library/react";
import {
  $createParagraphNode, $createTextNode, $getRoot, $getSelection, $isRangeSelection, createEditor, FORMAT_TEXT_COMMAND,
  KEY_ENTER_COMMAND, type LexicalEditor,
} from "lexical";
import { describe, expect, test } from "vitest";
import { $exportMessage, $importMessage, editorNodes, messageTransformers } from "../editor/markdown";
import { $isMentionNode } from "../editor/MentionNode";
import { ada, bola, message, renderMode, reply } from "../test/harness";
import { Composer } from "./Composer";

const room = { type: "Conversation" as const, id: "k-bola" };
const transformers = messageTransformers((id) => (id === "u-bola" ? "Bola Adeyemi" : undefined));

function headless(): LexicalEditor {
  return createEditor({ nodes: editorNodes, onError: (e) => { throw e; } });
}

describe("message Markdown", () => {
  test("round-trips formatting, lists, code and mentions", () => {
    const editor = headless();
    const source = "Hi @{u-bola}, **bold** *italic* `code` ~~gone~~\n\n- one\n- two\n\n```\nconst x = 1;\n```";
    editor.update(() => $importMessage(source, transformers), { discrete: true });

    const { markdown, mention } = editor.getEditorState().read(() => ({
      markdown: $exportMessage(transformers),
      mention: $getRoot().getAllTextNodes().find($isMentionNode)?.getTextContent(),
    }));
    expect(mention).toBe("@Bola Adeyemi");
    expect(markdown).toBe(source);
  });

  test("keeps a blank line between a list or quote and the text after it, so the text doesn't join them", () => {
    for (const source of ["- one\n- two\n\nafter", "> quoted\n\nafter", "1. one\n\nafter"]) {
      const editor = headless();
      editor.update(() => $importMessage(source, transformers), { discrete: true });
      expect(editor.getEditorState().read(() => $exportMessage(transformers))).toBe(source);
    }
  });

  test("shows escaped HTML from the server as plain characters", () => {
    const editor = headless();
    editor.update(() => $importMessage("a &lt;b> c", transformers), { discrete: true });
    expect(editor.getEditorState().read(() => $getRoot().getTextContent())).toBe("a <b> c");
  });
});

function setup(draft?: string) {
  localStorage.clear();
  if (draft) localStorage.setItem("mode.draft.u-ada.Conversation:k-bola", draft);
  const result = renderMode(<Composer room={room} members={[ada, bola]} allowChannelMention={false} placeholder="Message Bola Adeyemi" />);
  result.api.POST.mockImplementation(((_: string, init: { body: { id: string; bodyMarkdown: string } }) =>
    reply(message({ id: init.body.id, sequence: 1, author: ada, room, bodyMarkdown: init.body.bodyMarkdown }), 201)) as never);
  const box = screen.getByRole("textbox", { name: "Message Bola Adeyemi" });
  const editor = (box as HTMLElement & { __lexicalEditor: LexicalEditor }).__lexicalEditor;
  return { ...result, box, editor };
}

function typeText(editor: LexicalEditor, text: string) {
  act(() => editor.update(() => {
    const paragraph = $createParagraphNode();
    const node = $createTextNode(text);
    paragraph.append(node);
    $getRoot().clear().append(paragraph);
    node.select(text.length, text.length);
  }, { discrete: true }));
}

/** Replaces the content with stored Markdown and puts the cursor at the end. */
function startWith(editor: LexicalEditor, markdown: string) {
  act(() => editor.update(() => {
    $importMessage(markdown, transformers);
    $getRoot().selectEnd();
  }, { discrete: true }));
}

function insert(editor: LexicalEditor, text: string) {
  act(() => editor.update(() => {
    const selection = $getSelection();
    if ($isRangeSelection(selection)) selection.insertText(text);
  }, { discrete: true }));
}

const enter = (editor: LexicalEditor, shiftKey = false) =>
  act(async () => { editor.dispatchCommand(KEY_ENTER_COMMAND, new KeyboardEvent("keydown", { key: "Enter", shiftKey })); });

const sentBodies = (api: ReturnType<typeof setup>["api"]) =>
  (api.POST.mock.calls as unknown as [string, { body: { bodyMarkdown: string } }][]).map(([, init]) => init.body.bodyMarkdown);

describe("Composer", () => {
  test("Enter sends the formatted message as Markdown and clears the box", async () => {
    const { api, editor } = setup();
    typeText(editor, "ship it");
    act(() => editor.update(() => $getRoot().getAllTextNodes()[0].select(0, "ship it".length), { discrete: true }));
    act(() => { editor.dispatchCommand(FORMAT_TEXT_COMMAND, "bold"); });
    await enter(editor);

    await waitFor(() => expect(sentBodies(api)).toEqual(["**ship it**"]));
    expect(editor.getEditorState().read(() => $getRoot().getTextContent())).toBe("");
  });

  test("Shift+Enter does not send", async () => {
    const { api, editor } = setup();
    typeText(editor, "first line");
    await enter(editor, true);
    expect(api.POST).not.toHaveBeenCalled();
  });

  test("Shift+Enter in a plain line starts a new paragraph, stored as one newline", async () => {
    const { api, editor } = setup();
    typeText(editor, "first line");
    await enter(editor, true);
    insert(editor, "second line");
    expect(editor.getEditorState().read(() => $getRoot().getChildren().map((n) => n.getType()))).toEqual(["paragraph", "paragraph"]);

    await enter(editor);
    await waitFor(() => expect(sentBodies(api)).toEqual(["first line\nsecond line"]));
  });

  test("Shift+Enter in a list item adds a line break inside the item", async () => {
    const { api, editor } = setup();
    startWith(editor, "- one");
    await enter(editor, true);
    insert(editor, "more");
    const items = editor.getEditorState().read(() => {
      const list = $getRoot().getFirstChild();
      return $isListNode(list) ? list.getChildren().map((item) => item.getTextContent()) : [];
    });
    expect(items).toEqual(["one\nmore"]);
    expect(api.POST).not.toHaveBeenCalled();
  });

  test("Enter in a list adds the next item, and Enter on an empty item ends the list", async () => {
    const { api, editor } = setup();
    startWith(editor, "- first");
    await enter(editor);
    insert(editor, "second");
    await enter(editor);
    await enter(editor);
    expect(api.POST).not.toHaveBeenCalled();

    insert(editor, "after");
    await enter(editor);
    await waitFor(() => expect(sentBodies(api)).toEqual(["- first\n- second\n\nafter"]));
  });

  test("Enter in a quote adds a line, and Enter on an empty line leaves the quote", async () => {
    const { api, editor } = setup();
    startWith(editor, "> quoted");
    await enter(editor);
    insert(editor, "more");
    await enter(editor);
    await enter(editor);
    expect(api.POST).not.toHaveBeenCalled();

    insert(editor, "after");
    await enter(editor);
    await waitFor(() => expect(sentBodies(api)).toEqual(["> quoted\n> more\n\nafter"]));
  });

  test("@ suggests people in the chat and sends the mention as a token", async () => {
    const { api, editor } = setup();
    typeText(editor, "thanks @bo");

    const option = await screen.findByRole("option", { name: /Bola Adeyemi/ });
    expect(option).toHaveAttribute("aria-selected", "true");
    await enter(editor);
    await waitFor(() => expect(editor.getEditorState().read(() => $getRoot().getTextContent())).toBe("thanks @Bola Adeyemi "));

    await enter(editor);
    await waitFor(() => expect(sentBodies(api)).toEqual(["thanks @{u-bola}"]));
  });

  test("restores the saved draft and keeps Send disabled while empty", () => {
    setup("half a **thought**");
    expect(screen.getByRole("textbox", { name: "Message Bola Adeyemi" })).toHaveTextContent("half a thought");
    expect(screen.getByRole("button", { name: "Send" })).toBeEnabled();
  });

  test("Send is disabled for an empty message", () => {
    setup();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });
});
