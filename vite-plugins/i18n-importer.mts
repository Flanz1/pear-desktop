import { basename, resolve, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { globSync } from 'glob';
import { Project } from 'ts-morph';

const __dirname = dirname(fileURLToPath(import.meta.url));
const globalProject = new Project({
  tsConfigFilePath: resolve(__dirname, '..', 'tsconfig.json'),
  skipAddingFilesFromTsConfig: true,
  skipLoadingLibFiles: true,
  skipFileDependencyResolution: true,
});

export const i18nImporter = () => {
  const srcPath = resolve(__dirname, '..', 'src');
  const plugins = globSync(['src/i18n/resources/*.json']).map((path) => {
    const nameWithExt = basename(path);
    const name = nameWithExt.replace(extname(nameWithExt), '');

    return { name, path };
  });

  const src = globalProject.createSourceFile(
    'vm:i18n',
    (writer) => {
      // One lazy loader per locale, so that callers can load only what they use.
      writer.writeLine('const loaders = {');
      for (const { name, path } of plugins) {
        const absolutePath = resolve(srcPath, '..', path).replace(
          /\\/g,
          '/',
        );

        writer.writeLine(
          `  "${name}": () => import('${absolutePath}'),`,
        );
      }
      writer.writeLine('};');
      writer.writeLine('export const languageResources = async (names) => {');
      writer.writeLine('  const wanted = Object.keys(loaders).filter(');
      writer.writeLine('    (name) => !names || names.includes(name),');
      writer.writeLine('  );');
      writer.writeLine('  const entries = await Promise.all(');
      writer.writeLine('    wanted.map(async (name) => [');
      writer.writeLine('      name,');
      writer.writeLine(
        '      { translation: (await loaders[name]()).default },',
      );
      writer.writeLine('    ]),');
      writer.writeLine('  );');
      writer.writeLine('  return Object.fromEntries(entries);');
      writer.writeLine('};');
      writer.blankLine();
    },
    { overwrite: true },
  );

  return src.getText();
};
