<div class="container">
	<div class="color-picker">
		<span>Select LEDs color:</span>
		{#each colors as color}
			<button
				type="button"
				class="swatch"
				class:selected={selectedColor === color}
				style="background-color: {color}"
				on:click={() => selectedColor = color}
				aria-label={color}
			></button>
		{/each}
	</div>

	<div class="display">
		{#each matrix as r, i}
		<div>
			{#each r as c, i2}
				<div
					class="led"
					style={matrix[i][i2] === 1 ? `background-color: ${selectedColor}` : ''}
					on:click={() => toggle(i, i2)}
				></div>
			{/each}
		</div>
		{/each}
	</div>

	<textarea bind:this={json}>
	{JSON.stringify(rotateExportCCW ? matrix.map((_, c) => matrix.map(r => r[c])) : matrix.map(col => col.slice().reverse()))}
	</textarea>

	<div class="controls">
		<button type="button" on:click={rotateCCW}>Rotate 90° CCW</button>
		<button type="button" on:click={rotateCW}>Rotate 90° CW</button>
		<button type="button" on:click={invert}>Invert</button>
		<button type="button" on:click={clear}>Clear</button>
		<button type="button" on:click={copy}>{buttonText}</button>
	</div>

	<label class="export-option">
		<input type="checkbox" bind:checked={rotateExportCCW} />
		Rotate exported matrix 90° CCW (for CW wired displays)
	</label>
</div>

<script>
	let json
	let buttonText = 'Copy Matrix to Clipboard'
	let rotateExportCCW = false
	const colors = ['lime', 'rgb(255,42,42)', 'rgb(255,208,0)', 'rgb(41,151,255)', 'rgb(240,240,250)']
	let selectedColor = colors[0]
	let matrix = new Array(8).fill(0).map(() => new Array(8).fill(0))
	
	function toggle (r, c) {
		matrix[r][c] = matrix[r][c] ? 0 : 1
	}

	function rotateCCW () {
		matrix = matrix.map((_, col) => matrix.map(row => row[col]).reverse())
	}

	function rotateCW () {
		matrix = matrix.map((_, col) => matrix.map(row => row[7 - col]))
	}

	function invert () {
		matrix = matrix.map(col => col.map(cell => cell ? 0 : 1))
	}

	function clear () {
		matrix = new Array(8).fill(0).map(() => new Array(8).fill(0))
	}
	
	function copy () {
		json.select()
		document.execCommand('copy')
		buttonText = 'Copied!'
		setTimeout(() => {
			buttonText = 'Copy Matrix to Clipboard'
		}, 2000)
	}	
</script>

<style>
	.container {
		display: flex;
		flex-direction: column;
		justify-content: center;
		align-items: center;
		height: 100vh;
		width: 100vw;
		font-family: sans-serif;
	}

	.color-picker {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-bottom: 12px;
		font-size: 16px;
	}

	.swatch {
		height: 24px;
		width: 24px;
		padding: 0;
		border-radius: 50%;
		border: 1px solid #555;
		cursor: pointer;
	}

	.swatch.selected {
		border: 2px solid black;
		box-shadow: 0 0 0 1px black;
	}

	.display {
		display: flex;
	}
	
	textarea {
		position: absolute;
		left: -400px;
	}
	
	.display > div {
		background-color: black;
	}
	
	.led {
		height: 32px;
		width: 32px;
		margin: 2px;
		border-radius: 16px;
		background-color: grey;
		cursor: pointer;
	}

	.controls {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 8px;
		margin-top: 12px;
	}

	.controls button {
		font-size: 16px;
		padding: 10px 18px;
		border: 2px solid darkslategrey;
		background: none;
		box-shadow: none;
		border-radius: 0px;
		cursor: pointer;
	}

	.controls button:hover {
		background: darkslategrey;
		color: white;
	}

	.export-option {
		display: flex;
		align-items: center;
		gap: 6px;
		margin-top: 10px;
		font-size: 15px;
		cursor: pointer;
	}
</style>
