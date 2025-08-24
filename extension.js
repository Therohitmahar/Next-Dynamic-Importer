const vscode = require("vscode");

// --- GLOBAL STATE FLAGS ---
let isApplyingEdit = false;
let wasTriggeredByPaste = false;

// NOTE: This regex only handles default imports. You may want to expand it
// later to handle named imports like: import { MyComponent } from './path';
const IMPORT_REGEX = /^\s*import\s+(\w+)\s+from\s+['"](.+?)['"];?/;

function isCommented(lineText) {
  const trimmed = lineText.trim();
  return (
    trimmed.startsWith("//") ||
    trimmed.startsWith("/*") ||
    trimmed.startsWith("*")
  );
}

function shouldSkipImport(componentName, importPath) {
  // Skip React, Next, and other common modules
  const skipModules = [
    "react",
    "react-dom",
    "next/dynamic",
    "next/link",
    "next/image",
  ];
  return skipModules.includes(importPath) || componentName === "React";
}

// Your core logic for creating the dynamic import (unchanged)
function convertSelectionToDynamic(
  document,
  selection,
  { ssrFalse = false } = {}
) {
  const edit = new vscode.WorkspaceEdit();
  let hasInsertedDynamicImport = false;

  for (
    let lineNum = selection.start.line;
    lineNum <= selection.end.line;
    lineNum++
  ) {
    const line = document.lineAt(lineNum);

    if (isCommented(line.text)) {
      continue;
    }

    const match = line.text.match(IMPORT_REGEX);
    if (match) {
      const componentName = match[1];
      const importPath = match[2];

      if (shouldSkipImport(componentName, importPath)) {
        continue;
      }

      const optionsPart = ssrFalse ? ", { ssr: false }" : "";
      const dynamicImportString = `const ${componentName} = dynamic(() => import('${importPath}')${optionsPart});`;

      edit.replace(document.uri, line.range, dynamicImportString);
      hasInsertedDynamicImport = true;
    }
  }

  if (
    hasInsertedDynamicImport &&
    !document.getText().includes("import dynamic from 'next/dynamic'")
  ) {
    edit.insert(
      document.uri,
      new vscode.Position(0, 0),
      "import dynamic from 'next/dynamic';\n"
    );
  }

  return edit;
}

// Your function for manual conversion (unchanged)
async function runConvert({ ssrFalse = false } = {}) {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return;

  const document = editor.document;
  const selections = editor.selections;
  const combinedEdit = new vscode.WorkspaceEdit();

  for (const selection of selections) {
    const edit = convertSelectionToDynamic(document, selection, { ssrFalse });
    for (const [uri, edits] of edit.entries()) {
      combinedEdit.set(uri, (combinedEdit.get(uri) || []).concat(edits));
    }
  }

  if (combinedEdit.size > 0) {
    // IMPORTANT: Set flag here for manual edits as well
    try {
      isApplyingEdit = true;
      await vscode.workspace.applyEdit(combinedEdit);
    } finally {
      isApplyingEdit = false;
    }
  } else {
    vscode.window.showInformationMessage(
      "No valid imports found in selection."
    );
  }
}

// --- EXTENSION ACTIVATION ---
function activate(context) {
  console.log("Next Dynamic Importer is now active!");

  // --- 1. REGISTER COMMANDS & PASTE SPY ---

  const spyOnPasteCommand = vscode.commands.registerCommand(
    "my-import-formatter.spyOnPaste",
    async (args) => {
      wasTriggeredByPaste = true;
      try {
        await vscode.commands.executeCommand(
          "editor.action.clipboardPasteAction",
          args
        );
      } finally {
        setTimeout(() => {
          wasTriggeredByPaste = false;
        }, 100);
      }
    }
  );

  const convertToDynamic = vscode.commands.registerCommand(
    "next-dynamic-importer.convertToDynamicImport",
    () => runConvert({ ssrFalse: false })
  );

  const convertToDynamicSSRFalse = vscode.commands.registerCommand(
    "next-dynamic-importer.convertToDynamicImportSSRFalse",
    () => runConvert({ ssrFalse: true })
  );

  // --- 2. REGISTER THE ROBUST DOCUMENT CHANGE LISTENER ---

  const docChangeListener = vscode.workspace.onDidChangeTextDocument(
    async (event) => {
      // Guard 1: Ignore changes from our own edits to prevent infinite loops.
      if (isApplyingEdit) {
        return;
      }
      // Guard 2: Ignore changes known to be from a paste command.
      if (wasTriggeredByPaste) {
        return;
      }
      // Basic check for valid changes
      if (event.contentChanges.length === 0) {
        return;
      }

      const change = event.contentChanges[0];
      const insertedText = change.text;

      // Guard 3: Heuristic check for other pastes (multi-line, indented).
      if (
        insertedText.trim().includes("\n") ||
        insertedText.startsWith(" ") ||
        insertedText.startsWith("\t")
      ) {
        return;
      }

      // --- CORE LOGIC: If all guards pass, process the auto-import ---
      if (IMPORT_REGEX.test(insertedText)) {
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
          return;
        }

        const importLine = event.document.lineAt(change.range.start.line);
        const selection = new vscode.Selection(
          importLine.range.start,
          importLine.range.end
        );

        // Use your existing logic to generate the replacement edit
        const edit = convertSelectionToDynamic(event.document, selection);

        // Apply the edit, safely wrapped with our flag to prevent loops
        if (edit.size > 0) {
          try {
            isApplyingEdit = true;
            await vscode.workspace.applyEdit(edit);
          } finally {
            isApplyingEdit = false;
          }
        }
      }
    }
  );

  // Push all disposables to context subscriptions for proper cleanup
  context.subscriptions.push(
    spyOnPasteCommand,
    convertToDynamic,
    convertToDynamicSSRFalse,
    docChangeListener
  );
}

function deactivate() {}

module.exports = {
  activate,
  deactivate,
};
