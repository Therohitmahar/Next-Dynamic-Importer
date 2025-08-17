const vscode = require("vscode");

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
  // Skip React and ReactDOM imports (extendable later)
  const skipModules = ["react", "react-dom"];
  return skipModules.includes(importPath) || componentName === "React";
}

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

      // ✅ Skip React / ReactDOM
      if (shouldSkipImport(componentName, importPath)) {
        continue;
      }

      const optionsPart = ssrFalse ? ", { ssr: false }" : "";
      const dynamicImportString = `const ${componentName} = dynamic(() => import('${importPath}')${optionsPart})`;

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
    await vscode.workspace.applyEdit(combinedEdit);
  } else {
    vscode.window.showInformationMessage(
      "No valid imports found in selection."
    );
  }
}

function activate(context) {
  console.log("Next Dynamic Importer is now active!");

  // Manual commands
  context.subscriptions.push(
    vscode.commands.registerCommand(
      "next-dynamic-importer.convertToDynamicImport",
      () => runConvert({ ssrFalse: false })
    )
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "next-dynamic-importer.convertToDynamicImportSSRFalse",
      () => runConvert({ ssrFalse: true })
    )
  );

  // Intercept auto-import acceptance
  vscode.workspace.onDidChangeTextDocument(async (event) => {
    if (event.contentChanges.length === 0) return;
    const change = event.contentChanges[0];

    // Only run if a new import line was added by auto-import
    if (IMPORT_REGEX.test(change.text)) {
      const editor = vscode.window.activeTextEditor;
      if (!editor) return;

      const importLine = event.document.lineAt(change.range.start.line);
      const selection = new vscode.Selection(
        importLine.range.start,
        importLine.range.end
      );

      const edit = convertSelectionToDynamic(event.document, selection);
      await vscode.workspace.applyEdit(edit);
    }
  });
}

function deactivate() {}

module.exports = {
  activate,
  deactivate,
};
