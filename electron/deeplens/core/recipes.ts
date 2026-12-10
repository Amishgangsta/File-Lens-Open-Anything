// ============================================================
// ORIGINAL SOFTWARE
//
// Creator: Randy Vickers
// Software Architect: Randy Vickers
// Copyright (c) 2026 Randy Vickers
//
// License: MIT
// File Lens is distributed under the MIT License, permitting use,
// modification, redistribution, and commercial application, subject to
// preservation of the original copyright and license notices; attribution
// to File Lens by Randy Vickers is encouraged.
// See the LICENSE file.
// ============================================================
/** Saved recipes (idea from Velociraptor artifacts): a named list of plug-ins to run on a target. */

export type RecipeStep = { plugin: string; settings?: Record<string, unknown> };
export type Recipe = { name: string; description: string; steps: RecipeStep[] };

/** The saved recipes, built in so they travel inside the app and the agent bundle. */
export const RECIPES: Recipe[] = [
  {
    "name": "drive-check",
    "description": "Examine a drive image: its layout and file systems, every file with its times, deleted files (listed and recovered), NTFS hidden streams and changed-looking times, leftover data after file ends (slack), and files carved from raw data even where the file system no longer knows them. Make the image first with: deeplens image <case> <drive>. Carving can take long on big drives; limit it with --set carve.types=jpg,png,mov,mp4,doc,pdf,zip.",
    "steps": [
      {
        "plugin": "file-facts"
      },
      {
        "plugin": "disk-layout"
      },
      {
        "plugin": "file-system"
      },
      {
        "plugin": "ntfs-detail"
      },
      {
        "plugin": "recover-deleted"
      },
      {
        "plugin": "slack-space"
      },
      {
        "plugin": "carve"
      }
    ]
  },
  {
    "name": "release-check",
    "description": "Check a release build of one of your own apps: what is inside, the Android manifest or Python package details, a full decompile (Android), secrets in what ships, and how the release differs from your source. Give the repo with --set source-compare.repo=<folder or git URL> [--set source-compare.ref=<tag>], and for Android your build's name map with --set android-decompile.mapping=<mapping.txt>.",
    "steps": [
      {
        "plugin": "file-facts"
      },
      {
        "plugin": "hidden-data"
      },
      {
        "plugin": "zip-entries"
      },
      {
        "plugin": "android-manifest"
      },
      {
        "plugin": "native-libs"
      },
      {
        "plugin": "python-package"
      },
      {
        "plugin": "android-decompile",
        "settings": {
          "threads": 2
        }
      },
      {
        "plugin": "secrets-scan"
      },
      {
        "plugin": "source-compare"
      },
      {
        "plugin": "filelens",
        "settings": {
          "command": "identify"
        }
      }
    ]
  },
  {
    "name": "windows-check",
    "description": "Check Windows software you own or are allowed to examine (an installer, archive, single program or drive image), offline once the virus list and rule packs are downloaded. Everything inside is unpacked into the case and checked: who signed each program and whether it was changed after signing, what it claims to be and is able to do, Adobe package sizes and setup hooks, a ClamAV virus scan and YARA pattern rules. Nothing is installed or run.",
    "steps": [
      {
        "plugin": "file-facts"
      },
      {
        "plugin": "windows-program"
      },
      {
        "plugin": "hidden-data"
      },
      {
        "plugin": "windows-scan"
      },
      {
        "plugin": "adobe-packages"
      },
      {
        "plugin": "virus-scan"
      },
      {
        "plugin": "pattern-scan"
      }
    ]
  }
];

export function loadRecipes(): Recipe[] {
  return RECIPES;
}

export function findRecipe(name: string): Recipe | undefined {
  return RECIPES.find((r) => r.name === name);
}
