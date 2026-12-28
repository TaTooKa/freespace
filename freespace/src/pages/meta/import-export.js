import React from 'react';

import Layout from '@rocketseat/gatsby-theme-docs/src/components/Layout';
import Seo from '@rocketseat/gatsby-theme-docs/src/components/SEO';
import {
    clearAllLocalData,
    loadCharacterBundle,
    saveCharacterBundle,
} from '/src/lib/characterStorage';

export default function importExport() {
    function download(content, fileName, contentType) {
        var a = document.createElement("a");
        var file = new Blob([content], {type: contentType});
        a.href = URL.createObjectURL(file);
        a.download = fileName;
        a.click();
    }
    function importCharacter(e) {
        var file = e.target.files[0];
        if (!file) {
            return;
        }
        var reader = new FileReader();
        reader.onload = function(e) {
            try {
                const loadedCharacterData = JSON.parse(e.target.result);
                if (!saveCharacterBundle(loadedCharacterData)) {
                    alert("The character file could not be imported. No data was changed.");
                    return;
                }
                window.location.href = '/character-stats';
            } catch (error) {
                alert("Error while loading JSON file: " + error.message);
            }
        };
        reader.onerror = function() {
            alert("The selected file could not be read.");
        };
        reader.readAsText(file);
    }

    function exportCharacter() {
        const characterData = loadCharacterBundle();
        const characterName = characterData.character.name || 'character';
        const filename = characterName.replace(/[^a-z0-9]/gi, '_').toLowerCase();
        download(JSON.stringify(characterData), filename, 'application/json');
    }

    function deleteAllData() {
        if (clearAllLocalData()) {
            window.location.href = '/';
        } else {
            alert("Saved data could not be cleared. Please try again.");
        }
    }

    return (
        <Layout title="IMPORT/EXPORT">
            <Seo title="Import/Export" />
            <div class="import-export-container">
                <blockquote><p>This section allows you to import or export your character data for <i>safe backup</i>, or to "move" your game-state to another device (if, for example, you started playing in your smartphone and want to continue in your PC).<br/> You will need to copy the exported file to the new device and import it there manually.</p></blockquote>
                <h2>EXPORT CHARACTER</h2>
                <label for="export">Save current Character and game-state to a local file:</label><br/>
                <button id="export" onClick={exportCharacter}>Save</button>
                <blockquote><p>The data is saved locally as a JSON file into your default <i>Downloads</i> directory.</p></blockquote>
                <br/>
                <hr/>
                <br/>
                <h2>IMPORT CHARACTER</h2>
                <label for="import">Load Character and game-state from a local file:</label><br/>
                <input type="file" id="import" accept=".json" onChange={importCharacter}/>
                <br/>
                <br/>
                <br/>
                <hr/>
                <br/>
                <blockquote><p>Note that the <span class="turquoise bold">Free Space</span> web app already saves your character stats, traits and challenges using your browser's <i>localStorage</i>. Since this is similar to <i>web cookies</i>, it will get erased if you clear the cache, uninstall the app, etc. <br/>For that reason, it is recommended that you use this IMPORT/EXPORT functionality often to backup your progress safely.</p></blockquote>
                <br/>
                <h2>DELETE ALL DATA</h2>
                <label for="delete-all">Clear all data (<i>localStorage</i>) from this device:</label><br/>
                <button id="delete-all" onClick={deleteAllData}>DELETE</button>
                <blockquote><p>Use this function to clear all data at once when you need to reset the state of the entire app, or if you've found a breaking bug or a malfunction caused by a desync after a breaking update.<br/><b>WARNING</b>: This action cannot be undone.</p></blockquote>
                <hr/>
                <br/>
                <br/>
                <br/>
            </div>
        </Layout>
    );
}