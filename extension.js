// The module 'vscode' contains the VS Code extensibility API
// We use require() for CommonJS modules, which is standard for JS extensions.
const vscode = require("vscode");

// Regex to find a standard import statement.
// Captures: 1=Component Name, 2=Path
const IMPORT_REGEX = /import\s+(\w+)\s+from\s+['"](.+?)['"];?/;

/**
 * This class provides the "refactor" Code Action (the lightbulb on an existing import).
 * We add JSDoc comments to help VS Code understand the types.
 * @implements {vscode.CodeActionProvider}
 */
class DynamicImportActionProvider {
  /**
   * @param {vscode.TextDocument} document
   * @param {vscode.Range} range
   * @returns {vscode.CodeAction[] | undefined}
   */
  provideCodeActions(document, range) {
    const line = document.lineAt(range.start.line);
    const match = line.text.trim().match(IMPORT_REGEX);
    if (!match) {
      return;
    }

    const action = new vscode.CodeAction(
      "Convert to Next.js dynamic import",
      vscode.CodeActionKind.RefactorRewrite
    );
    action.edit = new vscode.WorkspaceEdit();

    const componentName = match[1];
    const importPath = match[2];

    const dynamicImportString = `const ${componentName} = dynamic(() => import('${importPath}'))`;
    action.edit.replace(document.uri, line.range, dynamicImportString);

    if (!document.getText().includes("import dynamic from 'next/dynamic'")) {
      const dynamicImportStatement = "import dynamic from 'next/dynamic';\n";
      action.edit.insert(
        document.uri,
        new vscode.Position(0, 0),
        dynamicImportStatement
      );
    }
    return [action];
  }
}

/**
 * This is the main entry point for the extension.
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {
  console.log(
    'Congratulations, your extension "next-dynamic-importer" is now active!'
  );

  const selector = [
    "javascript",
    "typescript",
    "javascriptreact",
    "typescriptreact",
  ];

  // 1. Register the Refactoring Provider
  const refactorProvider = vscode.languages.registerCodeActionsProvider(
    selector,
    new DynamicImportActionProvider()
  );
  context.subscriptions.push(refactorProvider);

  // 2. Register our "Smart" Dynamic Import Command
  const commandDisposable = vscode.commands.registerCommand(
    "next-dynamic-importer.convertToDynamicImport",
    async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        return;
      }

      const document = editor.document;
      const position = editor.selection.active;
      const componentNameRange = document.getWordRangeAtPosition(position);
      if (!componentNameRange) {
        return;
      }

      const componentName = document.getText(componentNameRange);

      try {
        // Ask VS Code for all "quick fix" actions
        const allCodeActions = await vscode.commands.executeCommand(
          "vscode.executeCodeActionProvider",
          document.uri,
          componentNameRange
        );

        if (!allCodeActions) {
          return;
        }

        // Find the "Add import from..." action
        const importAction = allCodeActions.find(
          (action) =>
            action.kind &&
            action.kind.value === "quickfix" &&
            action.title.startsWith("Add import from")
        );

        if (!importAction || !importAction.edit) {
          vscode.window.showInformationMessage(
            `No import suggestion found for '${componentName}'.`
          );
          return;
        }

        // Extract the import path from the suggestion's edit
        let importPath;
        importAction.edit.entries().forEach(([uri, textEdits]) => {
          textEdits.forEach((textEdit) => {
            const match = textEdit.newText.match(IMPORT_REGEX);
            if (match && match[2]) {
              importPath = match[2];
            }
          });
        });

        if (!importPath) {
          return;
        }

        // Build our new dynamic import text
        const newEdit = new vscode.WorkspaceEdit();
        let lastImportLine = -1;
        for (let i = 0; i < document.lineCount; i++) {
          if (document.lineAt(i).text.startsWith("import ")) {
            lastImportLine = i;
          }
        }
        const insertPosition = new vscode.Position(lastImportLine + 1, 0);

        let textToInsert = "";
        if (
          !document.getText().includes("import dynamic from 'next/dynamic'")
        ) {
          textToInsert += "import dynamic from 'next/dynamic';\n";
        }
        textToInsert += `const ${componentName} = dynamic(() => import('${importPath}'));\n`;

        newEdit.insert(document.uri, insertPosition, textToInsert);
        await vscode.workspace.applyEdit(newEdit);
      } catch (error) {
        console.error("Failed to execute dynamic import command:", error);
      }
    }
  );

  context.subscriptions.push(commandDisposable);
}

// This method is called when your extension is deactivated
function deactivate() {}

module.exports = {
  activate,
  deactivate,
};
