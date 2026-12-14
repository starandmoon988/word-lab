$ErrorActionPreference = 'Continue'
$root = 'C:\Users\littl\.gemini\antigravity\scratch\ielts-word-lab'
$dictCache = @{}

function Fetch-JsonUrl {
  param([string]$Url, [int]$TimeoutMs = 5000)
  try {
    $req = [System.Net.HttpWebRequest]::Create($Url)
    $req.Method = 'GET'
    $req.Timeout = $TimeoutMs
    $req.ReadWriteTimeout = $TimeoutMs
    $req.UserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
    $resp = $req.GetResponse()
    try {
      $sr = New-Object System.IO.StreamReader($resp.GetResponseStream(), [System.Text.Encoding]::UTF8)
      $txt = $sr.ReadToEnd()
      $sr.Close()
      if ([string]::IsNullOrWhiteSpace($txt)) { return $null }
      return ($txt | ConvertFrom-Json)
    } finally {
      $resp.Close()
    }
  } catch {
    return $null
  }
}

function Clean-YoudaoGloss {
  param([string]$Raw)
  if ([string]::IsNullOrWhiteSpace($Raw)) { return @{ pos = ''; zh = '' } }
  $s = $Raw.Trim() -replace '．', '.'
  $pos = ''
  if ($s -match '^(?<p>(?:phr\.?\s*v|n\.pl|vt|vi|adj|adv|prep|pron|conj|interj|int|det|art|num|aux|v|n)\.?(?:\s*[,/&]\s*(?:phr\.?\s*v|n\.pl|vt|vi|adj|adv|prep|pron|conj|interj|int|det|art|num|aux|v|n)\.?)*)[\s\.]*(?<rest>.+)$') {
    $pos = $matches['p'].Trim() -replace '\bvt\b', 'v' -replace '\bvi\b', 'v' -replace '\bint\.', 'interj.' -replace '\s+', ''
    $s = $matches['rest'].Trim()
  }
  $s = [regex]::Replace($s, '<[^>]+>', '')
  $s = [regex]::Replace($s, '\s+', ' ').Trim()
  $parts = $s -split '[；;]' | ForEach-Object { $_.Trim() } | Where-Object { $_ }
  $top = ($parts | Select-Object -First 3) -join '；'
  if ($top.Length -gt 48) {
    $top = ($parts | Select-Object -First 2) -join '；'
  }
  return @{ pos = $pos; zh = $top }
}

function Resolve-YoudaoSuggest {
  param([string]$Word)
  $u = 'https://dict.youdao.com/suggest?num=1&doctype=json&q=' + [uri]::EscapeDataString($Word)
  $j = Fetch-JsonUrl -Url $u -TimeoutMs 3500
  $exp = $j.data.entries[0].explain
  if ([string]::IsNullOrWhiteSpace($exp)) { return $null }
  return (Clean-YoudaoGloss -Raw $exp)
}

function Resolve-DictEntry {
  param([string]$Word)
  $w = ($Word + '').Trim().ToLower()
  if ([string]::IsNullOrWhiteSpace($w)) { return $null }
  if ($dictCache.ContainsKey($w)) { return $dictCache[$w] }

  $zhParts = New-Object System.Collections.Generic.List[string]
  $posList = New-Object System.Collections.Generic.List[string]
  $phonetic = ''
  $example = ''
  $cnExample = ''
  $enDef = ''
  $audioUrl = ''
  $youdaoSyns = @{}
  $synCandidates = New-Object System.Collections.Generic.List[string]

  # 1. Mainstream Chinese Dictionary (Youdao ec + syno + blng_sents_part)
  $dictsParam = '{"count":3,"dicts":[["ec","syno","blng_sents_part"]]}'
  $ydUrl = 'https://dict.youdao.com/jsonapi?q=' + [uri]::EscapeDataString($w) + '&dicts=' + [uri]::EscapeDataString($dictsParam)
  $yd = Fetch-JsonUrl -Url $ydUrl -TimeoutMs 5500
  if ($yd -and $yd.ec -and $yd.ec.word -and $yd.ec.word.Count -gt 0) {
    $wObj = $yd.ec.word[0]
    if ($wObj.ukphone) { $phonetic = '/' + ($wObj.ukphone -replace '^/+|/+$', '') + '/' }
    elseif ($wObj.usphone) { $phonetic = '/' + ($wObj.usphone -replace '^/+|/+$', '') + '/' }
    if ($wObj.trs) {
      foreach ($t in ($wObj.trs | Select-Object -First 3)) {
        $rawTr = $t.tr[0].l.i[0]
        $parsed = Clean-YoudaoGloss -Raw $rawTr
        if ($parsed.pos -and -not $posList.Contains($parsed.pos.TrimEnd('.'))) {
          $posList.Add(($parsed.pos -replace '\.', ''))
        }
        if ($parsed.zh) {
          $prefix = if ($parsed.pos) { "$($parsed.pos) " } else { '' }
          $zhParts.Add("$prefix$($parsed.zh)")
        }
      }
    }
  }
  if ($zhParts.Count -eq 0) {
    $sug = Resolve-YoudaoSuggest -Word $w
    if ($sug -and $sug.zh) {
      if ($sug.pos) { $posList.Add(($sug.pos -replace '\.', '')) }
      $zhParts.Add($sug.zh)
    }
  }

  # Bilingual example from Youdao
  if ($yd -and $yd.blng_sents_part -and $yd.blng_sents_part.'sentence-pair') {
    foreach ($sp in $yd.blng_sents_part.'sentence-pair') {
      $se = ($sp.sentence + '').Trim()
      $st = ($sp.'sentence-translation' + '').Trim()
      if ($se -and $st -and $se.Length -le 140) {
        $example = $se
        $cnExample = $st
        break
      }
    }
  }

  # Synonyms from Youdao
  if ($yd -and $yd.syno -and $yd.syno.synos) {
    foreach ($grp in $yd.syno.synos) {
      $sPos = ($grp.syno.pos + '').Trim()
      $sTran = ($grp.syno.tran + '').Trim()
      foreach ($ws in $grp.syno.ws) {
        $sw = ($ws.w + '').Trim().ToLower()
        if ($sw -and $sw -ne $w -and $sw -match '^[a-z][a-z\s-]{1,28}$') {
          if (-not $youdaoSyns.ContainsKey($sw)) {
            $youdaoSyns[$sw] = @{ pos = $sPos; zh = $sTran }
          }
          if (-not $synCandidates.Contains($sw)) { $synCandidates.Add($sw) }
        }
      }
    }
  }

  # 2. Free Dictionary API (English definitions, audio, IPA, native synonyms)
  $daUrl = 'https://api.dictionaryapi.dev/api/v2/entries/en/' + [uri]::EscapeDataString($w)
  $da = Fetch-JsonUrl -Url $daUrl -TimeoutMs 5000
  $daEntry = if ($da -is [System.Array] -and $da.Count -gt 0) { $da[0] } else { $null }
  if ($daEntry) {
    if (-not $phonetic) {
      if ($daEntry.phonetic) { $phonetic = $daEntry.phonetic }
      elseif ($daEntry.phonetics) {
        foreach ($p in $daEntry.phonetics) { if ($p.text) { $phonetic = $p.text; break } }
      }
    }
    if ($daEntry.phonetics) {
      foreach ($p in $daEntry.phonetics) {
        if ($p.audio -and $p.audio -match '^https://') { $audioUrl = $p.audio; break }
      }
    }
    if ($daEntry.meanings) {
      foreach ($m in $daEntry.meanings) {
        if ($m.synonyms) {
          foreach ($s in $m.synonyms) {
            $sw = ($s + '').Trim().ToLower()
            if ($sw -and $sw -ne $w -and -not $synCandidates.Contains($sw)) { $synCandidates.Add($sw) }
          }
        }
        if ($m.definitions) {
          foreach ($d in $m.definitions) {
            if (-not $enDef -and $d.definition) { $enDef = $d.definition }
            if (-not $example -and $d.example) { $example = $d.example }
            if ($d.synonyms) {
              foreach ($s in $d.synonyms) {
                $sw = ($s + '').Trim().ToLower()
                if ($sw -and $sw -ne $w -and -not $synCandidates.Contains($sw)) { $synCandidates.Add($sw) }
              }
            }
          }
        }
      }
    }
  }

  # 3. Datamuse common English synonyms (rel_syn, then ml fallback)
  $dmUrl = 'https://api.datamuse.com/words?rel_syn=' + [uri]::EscapeDataString($w) + '&max=6'
  $dm = Fetch-JsonUrl -Url $dmUrl -TimeoutMs 4000
  $dmList = New-Object System.Collections.Generic.List[string]
  if ($dm) {
    foreach ($item in $dm) {
      $sw = ($item.word + '').Trim().ToLower()
      if ($sw -and $sw -ne $w -and $sw -match '^[a-z][a-z\s-]{1,24}$') { $dmList.Add($sw) }
    }
  }
  if ($dmList.Count -lt 2) {
    $dmMlUrl = 'https://api.datamuse.com/words?ml=' + [uri]::EscapeDataString($w) + '&max=5'
    $dmMl = Fetch-JsonUrl -Url $dmMlUrl -TimeoutMs 4000
    if ($dmMl) {
      foreach ($item in $dmMl) {
        $sw = ($item.word + '').Trim().ToLower()
        if ($sw -and $sw -ne $w -and $sw -match '^[a-z][a-z\s-]{1,24}$' -and -not $dmList.Contains($sw)) {
          $dmList.Add($sw)
        }
      }
    }
  }

  # Merge prioritized synonyms: prefer Datamuse common English + DictionaryAPI + Youdao
  $orderedSyns = New-Object System.Collections.Generic.List[string]
  foreach ($sw in $dmList) { if (-not $orderedSyns.Contains($sw)) { $orderedSyns.Add($sw) } }
  foreach ($sw in $synCandidates) { if (-not $orderedSyns.Contains($sw)) { $orderedSyns.Add($sw) } }
  $finalSyns = $orderedSyns.ToArray() | Select-Object -First 4

  $synDetails = New-Object System.Collections.Generic.List[hashtable]
  foreach ($sw in $finalSyns) {
    $sug = Resolve-YoudaoSuggest -Word $sw
    if ($sug -and $sug.zh) {
      $synDetails.Add(@{ w = $sw; pos = $sug.pos; zh = $sug.zh })
    } elseif ($youdaoSyns.ContainsKey($sw)) {
      $info = $youdaoSyns[$sw]
      $synDetails.Add(@{ w = $sw; pos = $info.pos; zh = $info.zh })
    } else {
      $synDetails.Add(@{ w = $sw; pos = ''; zh = '' })
    }
  }

  $zhFinal = ($zhParts.ToArray() | Select-Object -First 2) -join ' '
  if (-not $zhFinal -and $enDef) { $zhFinal = $enDef }
  $posFinal = ($posList.ToArray() | Select-Object -First 2) -join ','
  if (-not $posFinal -and $daEntry -and $daEntry.meanings -and $daEntry.meanings[0].partOfSpeech) {
    $posFinal = $daEntry.meanings[0].partOfSpeech
  }

  $res = [ordered]@{
    w            = $w
    zh           = $zhFinal
    cnDefinition = $zhFinal
    pos          = $posFinal
    phonetic     = $phonetic
    syn          = ($finalSyns -join ';')
    synDetails   = $synDetails.ToArray()
    example      = $example
    cnExample    = $cnExample
    definition   = $enDef
    audioUrl     = $audioUrl
    source       = 'youdao+dictapi'
  }
  if ($zhFinal -or $synDetails.Count -gt 0) {
    $dictCache[$w] = $res
  }
  return $res
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add('http://127.0.0.1:8766/')
$listener.Start()
Write-Output 'LISTENING http://127.0.0.1:8766/ WITH /api/dict'

while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  try {
    $absPath = $ctx.Request.Url.AbsolutePath
    $ctx.Response.Headers.Add('Cache-Control', 'no-store, no-cache, must-revalidate')
    $ctx.Response.Headers.Add('Pragma', 'no-cache')
    $ctx.Response.Headers.Add('Expires', '0')
    if ($absPath -eq '/api/dict') {
      $q = $ctx.Request.QueryString['q']
      $ctx.Response.Headers.Add('Access-Control-Allow-Origin', '*')
      $ctx.Response.ContentType = 'application/json; charset=utf-8'
      if ([string]::IsNullOrWhiteSpace($q)) {
        $ctx.Response.StatusCode = 400
        $errBytes = [System.Text.Encoding]::UTF8.GetBytes('{"error":"missing_q"}')
        $ctx.Response.OutputStream.Write($errBytes, 0, $errBytes.Length)
      } else {
        $entry = Resolve-DictEntry -Word $q
        if ($entry -and $entry.zh) {
          $json = $entry | ConvertTo-Json -Depth 5 -Compress
          $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
          $ctx.Response.StatusCode = 200
          $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
        } else {
          $ctx.Response.StatusCode = 404
          $errBytes = [System.Text.Encoding]::UTF8.GetBytes('{"error":"not_found"}')
          $ctx.Response.OutputStream.Write($errBytes, 0, $errBytes.Length)
        }
      }
      $ctx.Response.Close()
      continue
    }

    $rel = $absPath.TrimStart('/')
    if ([string]::IsNullOrEmpty($rel)) { $rel = 'index.html' }
    $path = Join-Path $root ($rel -replace '/', '\')
    if (Test-Path $path -PathType Leaf) {
      $bytes = [System.IO.File]::ReadAllBytes($path)
      if ($path.EndsWith('.html')) { $ctx.Response.ContentType = 'text/html; charset=utf-8' }
      elseif ($path.EndsWith('.svg')) { $ctx.Response.ContentType = 'image/svg+xml; charset=utf-8' }
      elseif ($path.EndsWith('.png')) { $ctx.Response.ContentType = 'image/png' }
      elseif ($path.EndsWith('.jpg') -or $path.EndsWith('.jpeg')) { $ctx.Response.ContentType = 'image/jpeg' }
      elseif ($path.EndsWith('.css')) { $ctx.Response.ContentType = 'text/css; charset=utf-8' }
      elseif ($path.EndsWith('.js') -or $path.EndsWith('.cjs')) { $ctx.Response.ContentType = 'application/javascript; charset=utf-8' }
      elseif ($path.EndsWith('.json')) { $ctx.Response.ContentType = 'application/json; charset=utf-8' }
      else { $ctx.Response.ContentType = 'application/octet-stream' }
      $ctx.Response.StatusCode = 200
      $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    } else {
      $ctx.Response.StatusCode = 404
    }
  } catch {
    try { $ctx.Response.StatusCode = 500 } catch {}
  } finally {
    try { $ctx.Response.Close() } catch {}
  }
}
