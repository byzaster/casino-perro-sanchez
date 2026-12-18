$ErrorActionPreference = 'Stop'
$root = 'c:\Users\Usuario\Desktop\Ruleta'
$port = 8765

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://127.0.0.1:$port/")
$listener.Start()
Write-Host "Casino Perro Sánchez Multijugador (Local PS) activo en http://127.0.0.1:$port/"

$mimeTypes = @{
  '.html' = 'text/html; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.js'   = 'application/javascript; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.svg'  = 'image/svg+xml'
  '.png'  = 'image/png'
  '.jpg'  = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
}

$script:EuroSeq = @(0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26)
$script:HandNames = @('Carta Alta','Pareja','Doble Pareja','Trío','Escalera','Color','Full House','Póker','Escalera de Color','Escalera Real')
$script:Rooms = @{}
$script:OnlineUsers = @{}
$script:GlobalWins = New-Object System.Collections.ArrayList
$script:Rng = New-Object System.Random
$script:DataDir = Join-Path $root 'data'
$script:AccountsFile = Join-Path $script:DataDir 'accounts.json'
$script:Accounts = @{}

function Get-Sha256Hex([string]$text) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($text)
    $hash = $sha.ComputeHash($bytes)
    return ([System.BitConverter]::ToString($hash) -replace '-', '').ToLowerInvariant()
  } finally {
    $sha.Dispose()
  }
}

function New-PasswordHash([string]$password) {
  $salt = [Guid]::NewGuid().ToString('N').Substring(0, 16)
  $digest = Get-Sha256Hex "$salt`:$password"
  return "$salt`:$digest"
}

function Test-PasswordHash([string]$password, [string]$stored) {
  if ([string]::IsNullOrWhiteSpace($stored) -or -not $stored.Contains(':')) { return $false }
  $parts = $stored.Split(':', 2)
  $expected = Get-Sha256Hex "$($parts[0])`:$password"
  return ($expected -eq $parts[1])
}

function Get-PublicAccount($acc) {
  $nowS = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $turnSec = if ($room.poker.stage -ne 'idle' -and $room.poker.stage -ne 'showdown' -and $room.poker.turnDeadline -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.turnDeadline - $nowS) / 1000.0))
  } else { 0 }
  $dealSec = if ($room.poker.stage -eq 'showdown' -and $room.poker.autoDealAt -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.autoDealAt - $nowS) / 1000.0))
  } else { 0 }

  return @{
    username = $acc.username
    displayName = $acc.displayName
    avatarImg = $acc.avatarImg
    balance = [int]$acc.balance
    vault = [int]$acc.vault
    bonusClaimsUsed = [int]$acc.bonusClaimsUsed
    bonusClaimDate = $acc.bonusClaimDate
    lastBonusClaimAt = [long]$acc.lastBonusClaimAt
    autoVaultPoker = [bool]$acc.autoVaultPoker
    autoVaultRoulette = [bool]$acc.autoVaultRoulette
    updatedAt = [long]$acc.updatedAt
  }
}

function Load-AccountsDisk {
  try {
    if (-not (Test-Path $script:AccountsFile)) { return }
    $raw = [System.IO.File]::ReadAllText($script:AccountsFile, [System.Text.Encoding]::UTF8)
    if ([string]::IsNullOrWhiteSpace($raw)) { return }
    $parsed = $raw | ConvertFrom-Json
    foreach ($prop in $parsed.PSObject.Properties) {
      $v = $prop.Value
      $script:Accounts[$prop.Name] = @{
        username = "$($v.username)"
        passHash = "$($v.passHash)"
        authToken = if ($v.authToken) { "$($v.authToken)" } else { '' }
        displayName = if ($v.displayName) { "$($v.displayName)" } else { "$($v.username)" }
        avatarImg = if ($v.avatarImg) { "$($v.avatarImg)" } else { '' }
        balance = [Math]::Max(0, [int]$v.balance)
        vault = [Math]::Max(0, [int]$v.vault)
        bonusClaimsUsed = [Math]::Max(0, [int]$v.bonusClaimsUsed)
        bonusClaimDate = if ($v.bonusClaimDate) { "$($v.bonusClaimDate)" } else { (Get-Date).ToString('yyyy-MM-dd') }
        lastBonusClaimAt = [long]$v.lastBonusClaimAt
        autoVaultPoker = if ($null -ne $v.autoVaultPoker) { [bool]$v.autoVaultPoker } else { $true }
        autoVaultRoulette = if ($null -ne $v.autoVaultRoulette) { [bool]$v.autoVaultRoulette } else { $true }
        updatedAt = [long]$v.updatedAt
      }
    }
  } catch {
    Write-Host "Load-AccountsDisk error: $_"
  }
}

function Save-AccountsDisk {
  try {
    if (-not (Test-Path $script:DataDir)) {
      New-Item -ItemType Directory -Force -Path $script:DataDir | Out-Null
    }
    $json = ($script:Accounts | ConvertTo-Json -Depth 8 -Compress)
    [System.IO.File]::WriteAllText($script:AccountsFile, $json, [System.Text.Encoding]::UTF8)
  } catch {
    Write-Host "Save-AccountsDisk error: $_"
  }
}

function Sync-PlayerToProfile($player) {
  if ($null -eq $player -or [string]::IsNullOrWhiteSpace($player.accountKey)) { return }
  if (-not $script:Accounts.ContainsKey($player.accountKey)) { return }
  $acc = $script:Accounts[$player.accountKey]
  $acc.displayName = "$($player.name)".Trim()
  $acc.avatarImg = Sanitize-AvatarImg $player.avatarImg
  $acc.balance = [Math]::Max(0, [int]$player.balance)
  $acc.vault = [Math]::Max(0, [int]$player.vault)
  $acc.bonusClaimsUsed = [Math]::Max(0, [int]$player.bonusClaimsUsed)
  $acc.bonusClaimDate = if ($player.bonusClaimDate) { "$($player.bonusClaimDate)" } else { (Get-Date).ToString('yyyy-MM-dd') }
  $acc.lastBonusClaimAt = [long]$player.lastBonusClaimAt
  $acc.autoVaultPoker = [bool]$player.autoVaultPoker
  $acc.autoVaultRoulette = [bool]$player.autoVaultRoulette
  $acc.updatedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  Save-AccountsDisk
}

Load-AccountsDisk

function New-RoomCode {
  $chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  do {
    $code = -join (1..6 | ForEach-Object { $chars[$script:Rng.Next(0, $chars.Length)] })
  } while ($script:Rooms.ContainsKey($code))
  return $code
}

function New-ShuffledDeck([int]$handNum) {
  $suits = @(
    @{ symbol = [char]0x2660; color = 'black' },
    @{ symbol = [char]0x2665; color = 'red' },
    @{ symbol = [char]0x2666; color = 'red' },
    @{ symbol = [char]0x2663; color = 'black' }
  )
  $ranks = @(
    @{ val = 2; label = '2' }, @{ val = 3; label = '3' }, @{ val = 4; label = '4' },
    @{ val = 5; label = '5' }, @{ val = 6; label = '6' }, @{ val = 7; label = '7' },
    @{ val = 8; label = '8' }, @{ val = 9; label = '9' }, @{ val = 10; label = '10' },
    @{ val = 11; label = 'J' }, @{ val = 12; label = 'Q' }, @{ val = 13; label = 'K' },
    @{ val = 14; label = 'A' }
  )
  $deck = New-Object System.Collections.ArrayList
  $idx = 0
  foreach ($s in $suits) {
    foreach ($r in $ranks) {
      [void]$deck.Add(@{
        uid = "mh$handNum-c$idx"
        val = $r.val
        label = $r.label
        suit = "$($s.symbol)"
        color = $s.color
      })
      $idx++
    }
  }
  for ($i = $deck.Count - 1; $i -gt 0; $i--) {
    $j = $script:Rng.Next(0, $i + 1)
    $tmp = $deck[$i]
    $deck[$i] = $deck[$j]
    $deck[$j] = $tmp
  }
  return $deck
}

function Pop-Card($pk) {
  $card = $pk.deck[$pk.deckIdx]
  $pk.deckIdx++
  return $card
}

function Compare-Tuples($a, $b) {
  $len = [Math]::Max($a.Count, $b.Count)
  for ($i = 0; $i -lt $len; $i++) {
    $va = if ($i -lt $a.Count) { $a[$i] } else { 0 }
    $vb = if ($i -lt $b.Count) { $b[$i] } else { 0 }
    if ($va -ne $vb) { return $va - $vb }
  }
  return 0
}

function Evaluate-5($cards) {
  $vals = @($cards | ForEach-Object { [int]$_.val } | Sort-Object -Descending)
  $suit0 = $cards[0].suit
  $isFlush = @($cards | Where-Object { $_.suit -eq $suit0 }).Count -eq 5

  $unique = @($vals | Select-Object -Unique)
  $straightHigh = 0
  if ($unique.Count -eq 5) {
    if ($unique[0] - $unique[4] -eq 4) { $straightHigh = $unique[0] }
    elseif ($unique[0] -eq 14 -and $unique[1] -eq 5 -and $unique[4] -eq 2) { $straightHigh = 5 }
  }

  $counts = @{}
  foreach ($v in $vals) {
    if ($counts.ContainsKey($v)) { $counts[$v]++ } else { $counts[$v] = 1 }
  }
  $groups = @($counts.GetEnumerator() | Sort-Object @{Expression={$_.Value}; Descending=$true}, @{Expression={$_.Key}; Descending=$true})

  if ($isFlush -and $straightHigh -gt 0) {
    $rk = if ($straightHigh -eq 14) { 9 } else { 8 }
    $nowS = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $turnSec = if ($room.poker.stage -ne 'idle' -and $room.poker.stage -ne 'showdown' -and $room.poker.turnDeadline -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.turnDeadline - $nowS) / 1000.0))
  } else { 0 }
  $dealSec = if ($room.poker.stage -eq 'showdown' -and $room.poker.autoDealAt -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.autoDealAt - $nowS) / 1000.0))
  } else { 0 }

  return @{ rank = $rk; name = $script:HandNames[$rk]; tuple = @($rk, $straightHigh) }
  }
  if ($groups[0].Value -eq 4) {
    $nowS = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $turnSec = if ($room.poker.stage -ne 'idle' -and $room.poker.stage -ne 'showdown' -and $room.poker.turnDeadline -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.turnDeadline - $nowS) / 1000.0))
  } else { 0 }
  $dealSec = if ($room.poker.stage -eq 'showdown' -and $room.poker.autoDealAt -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.autoDealAt - $nowS) / 1000.0))
  } else { 0 }

  return @{ rank = 7; name = $script:HandNames[7]; tuple = @(7, $groups[0].Key, $groups[1].Key) }
  }
  if ($groups[0].Value -eq 3 -and $groups[1].Value -eq 2) {
    $nowS = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $turnSec = if ($room.poker.stage -ne 'idle' -and $room.poker.stage -ne 'showdown' -and $room.poker.turnDeadline -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.turnDeadline - $nowS) / 1000.0))
  } else { 0 }
  $dealSec = if ($room.poker.stage -eq 'showdown' -and $room.poker.autoDealAt -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.autoDealAt - $nowS) / 1000.0))
  } else { 0 }

  return @{ rank = 6; name = $script:HandNames[6]; tuple = @(6, $groups[0].Key, $groups[1].Key) }
  }
  if ($isFlush) {
    $nowS = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $turnSec = if ($room.poker.stage -ne 'idle' -and $room.poker.stage -ne 'showdown' -and $room.poker.turnDeadline -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.turnDeadline - $nowS) / 1000.0))
  } else { 0 }
  $dealSec = if ($room.poker.stage -eq 'showdown' -and $room.poker.autoDealAt -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.autoDealAt - $nowS) / 1000.0))
  } else { 0 }

  return @{ rank = 5; name = $script:HandNames[5]; tuple = (@(5) + $vals) }
  }
  if ($straightHigh -gt 0) {
    $nowS = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $turnSec = if ($room.poker.stage -ne 'idle' -and $room.poker.stage -ne 'showdown' -and $room.poker.turnDeadline -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.turnDeadline - $nowS) / 1000.0))
  } else { 0 }
  $dealSec = if ($room.poker.stage -eq 'showdown' -and $room.poker.autoDealAt -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.autoDealAt - $nowS) / 1000.0))
  } else { 0 }

  return @{ rank = 4; name = $script:HandNames[4]; tuple = @(4, $straightHigh) }
  }
  if ($groups[0].Value -eq 3) {
    $nowS = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $turnSec = if ($room.poker.stage -ne 'idle' -and $room.poker.stage -ne 'showdown' -and $room.poker.turnDeadline -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.turnDeadline - $nowS) / 1000.0))
  } else { 0 }
  $dealSec = if ($room.poker.stage -eq 'showdown' -and $room.poker.autoDealAt -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.autoDealAt - $nowS) / 1000.0))
  } else { 0 }

  return @{ rank = 3; name = $script:HandNames[3]; tuple = @(3, $groups[0].Key, $groups[1].Key, $groups[2].Key) }
  }
  if ($groups[0].Value -eq 2 -and $groups[1].Value -eq 2) {
    $nowS = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $turnSec = if ($room.poker.stage -ne 'idle' -and $room.poker.stage -ne 'showdown' -and $room.poker.turnDeadline -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.turnDeadline - $nowS) / 1000.0))
  } else { 0 }
  $dealSec = if ($room.poker.stage -eq 'showdown' -and $room.poker.autoDealAt -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.autoDealAt - $nowS) / 1000.0))
  } else { 0 }

  return @{ rank = 2; name = $script:HandNames[2]; tuple = @(2, $groups[0].Key, $groups[1].Key, $groups[2].Key) }
  }
  if ($groups[0].Value -eq 2) {
    $nowS = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $turnSec = if ($room.poker.stage -ne 'idle' -and $room.poker.stage -ne 'showdown' -and $room.poker.turnDeadline -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.turnDeadline - $nowS) / 1000.0))
  } else { 0 }
  $dealSec = if ($room.poker.stage -eq 'showdown' -and $room.poker.autoDealAt -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.autoDealAt - $nowS) / 1000.0))
  } else { 0 }

  return @{ rank = 1; name = $script:HandNames[1]; tuple = @(1, $groups[0].Key, $groups[1].Key, $groups[2].Key, $groups[3].Key) }
  }
  $nowS = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $turnSec = if ($room.poker.stage -ne 'idle' -and $room.poker.stage -ne 'showdown' -and $room.poker.turnDeadline -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.turnDeadline - $nowS) / 1000.0))
  } else { 0 }
  $dealSec = if ($room.poker.stage -eq 'showdown' -and $room.poker.autoDealAt -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.autoDealAt - $nowS) / 1000.0))
  } else { 0 }

  return @{ rank = 0; name = $script:HandNames[0]; tuple = (@(0) + $vals) }
}

function Evaluate-BestHand($cards) {
  if ($cards.Count -lt 5) { return $null }
  if ($cards.Count -eq 5) { return Evaluate-5 $cards }
  $best = $null
  $n = $cards.Count
  for ($a = 0; $a -lt $n - 4; $a++) {
    for ($b = $a + 1; $b -lt $n - 3; $b++) {
      for ($c = $b + 1; $c -lt $n - 2; $c++) {
        for ($d = $c + 1; $d -lt $n - 1; $d++) {
          for ($e = $d + 1; $e -lt $n; $e++) {
            $res = Evaluate-5 @($cards[$a], $cards[$b], $cards[$c], $cards[$d], $cards[$e])
            if ($null -eq $best -or (Compare-Tuples $res.tuple $best.tuple) -gt 0) {
              $best = $res
            }
          }
        }
      }
    }
  }
  return $best
}

function Sanitize-AvatarImg($raw) {
  if ($null -eq $raw) { return '' }
  $s = "$raw".Trim()
  if ($s.StartsWith('preset:') -and $s.Length -le 24) { return $s }
  if ($s -match '^data:image/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$' -and $s.Length -le 65000) {
    return $s
  }
  return ''
}

function Add-RoomChat($room, [string]$sender, [string]$text, [bool]$isSystem = $false) {
  $clean = "$text".Trim()
  if ([string]::IsNullOrWhiteSpace($clean)) { return }
  if ($clean.Length -gt 160) { $clean = $clean.Substring(0, 160) }
  $sName = if ($sender) { "$sender".Trim() } else { 'Jugador' }
  if ($sName.Length -gt 20) { $sName = $sName.Substring(0, 20) }
  [void]$room.chat.Add(@{
    id = [Guid]::NewGuid().ToString('N').Substring(0,8)
    sender = $sName
    text = $clean
    isSystem = $isSystem
    time = (Get-Date).ToString('HH:mm')
  })
  while ($room.chat.Count -gt 40) { $room.chat.RemoveAt(0) }
}

function Credit-PlayerPayout($player, [int]$totalPayout, [int]$staked, [bool]$useAutoVault) {
  if ($totalPayout -le 0) { return @{ toBalance = 0; toVault = 0 } }
  $netProfit = [Math]::Max(0, $totalPayout - [Math]::Max(0, $staked))
  if ($useAutoVault -and $netProfit -gt 0) {
    $toBal = $totalPayout - $netProfit
    $player.balance += $toBal
    $player.vault += $netProfit
    $nowS = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $turnSec = if ($room.poker.stage -ne 'idle' -and $room.poker.stage -ne 'showdown' -and $room.poker.turnDeadline -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.turnDeadline - $nowS) / 1000.0))
  } else { 0 }
  $dealSec = if ($room.poker.stage -eq 'showdown' -and $room.poker.autoDealAt -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.autoDealAt - $nowS) / 1000.0))
  } else { 0 }

  return @{ toBalance = $toBal; toVault = $netProfit }
  }
  $player.balance += $totalPayout
  $nowS = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $turnSec = if ($room.poker.stage -ne 'idle' -and $room.poker.stage -ne 'showdown' -and $room.poker.turnDeadline -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.turnDeadline - $nowS) / 1000.0))
  } else { 0 }
  $dealSec = if ($room.poker.stage -eq 'showdown' -and $room.poker.autoDealAt -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.autoDealAt - $nowS) / 1000.0))
  } else { 0 }

  return @{ toBalance = $totalPayout; toVault = 0 }
}

function Update-RoomTimers($room) {
  $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()

  # Resolver giro de ruleta al terminar los 6.5s
  if ($room.roulette.spinning -and $nowMs -ge $room.roulette.spinEndsAt) {
    $room.roulette.spinning = $false
    $winNum = [int]$room.roulette.winningNumber
    $room.roulette.history.Insert(0, $winNum)
    if ($room.roulette.history.Count -gt 18) { $room.roulette.history.RemoveAt(18) }

    $winners = New-Object System.Collections.ArrayList
    foreach ($p in $room.players) {
      $staked = 0
      $payout = 0
      foreach ($kv in $p.rouletteBets.GetEnumerator()) {
        $b = $kv.Value
        $staked += [int]$b.amount
        if ($b.numbers -contains $winNum) {
          $isGreenZero = ($b.id -eq 'straight-0') -or ($b.numbers.Count -eq 1 -and [int]$b.numbers[0] -eq 0)
          $payout += if ($isGreenZero) { [int]($b.amount * 500) } else { [int][Math]::Round($b.amount * (36.0 / $b.numbers.Count)) }
        }
      }
      if ($payout -gt 0) {
        $res = Credit-PlayerPayout $p $payout $staked ([bool]$p.autoVaultRoulette)
        if ($res.toVault -gt 0) {
          [void]$winners.Add("$($p.name) (+$payout € · $($res.toVault) € a Bóveda)")
        } else {
          [void]$winners.Add("$($p.name) (+$payout €)")
        }
      }
      $p.rouletteBets = @{}
    }
    if ($winners.Count -gt 0) {
      $room.roulette.statusMsg = "Número $winNum. Ganadores: $($winners -join ', ')"
    } else {
      $room.roulette.statusMsg = "Número $winNum. Hagan sus apuestas para la siguiente ronda."
    }
  }

  # Auto-avanzar All-In en Poker
  $pk = $room.poker
  if ($pk.autoNextAt -gt 0 -and $nowMs -ge $pk.autoNextAt) {
    $pk.autoNextAt = 0
    Advance-PokerStage $room
  }

  # Temporizador de turno de 15 segundos en Poker (Pasa si toCall=0, Retira si hay apuesta)
  if ($pk.stage -ne 'idle' -and $pk.stage -ne 'showdown' -and $pk.autoNextAt -eq 0 -and $pk.turnDeadline -gt 0 -and $nowMs -ge $pk.turnDeadline) {
    $pk.turnDeadline = 0
    if ($pk.turnIdx -ge 0 -and $pk.turnIdx -lt $room.players.Count) {
      $tp = $room.players[$pk.turnIdx]
      if (Poker-CanAct $tp) {
        $toCallT = [Math]::Max(0, $pk.currentBet - $tp.bet)
        $autoMove = if ($toCallT -eq 0) { 'call' } else { 'fold' }
        Handle-PokerMove $room $tp @{ move = $autoMove }
      }
    }
  }

  # Reparto automático de la siguiente mano tras Showdown (4.5s)
  if ($pk.stage -eq 'showdown' -and $pk.autoDealAt -gt 0 -and $nowMs -ge $pk.autoDealAt) {
    $pk.autoDealAt = 0
    Start-PokerHand $room
  }
}

function Poker-Deduct($room, $p, [int]$amt) {
  $actual = [Math]::Min($p.balance, [Math]::Max(0, $amt))
  if ($actual -le 0) { return 0 }
  $p.balance -= $actual
  $p.bet += $actual
  $p.totalCommitted = [int]$p.totalCommitted + $actual
  $room.poker.pot += $actual
  if ($p.balance -eq 0) { $p.allIn = $true }
  return $actual
}

function Poker-CanAct($p) {
  return (-not $p.folded) -and (-not $p.allIn)
}

function Get-NextNonFoldedIdx($room, [int]$afterIdx) {
  $cnt = $room.players.Count
  for ($i = 1; $i -le $cnt; $i++) {
    $idx = ($afterIdx + $i) % $cnt
    if (-not $room.players[$idx].folded) { return $idx }
  }
  return 0
}

function Start-PokerHand($room) {
  $cnt = $room.players.Count
  if ($cnt -lt 2) {
    $room.poker.statusMsg = 'Se necesitan al menos 2 jugadores en la sala para repartir.'
    return
  }
  $eligible = @($room.players | Where-Object { $_.balance -ge 20 })
  if ($eligible.Count -lt 2) {
    $room.poker.statusMsg = 'Al menos 2 jugadores necesitan 20 € o más (usa Bonus máx. 5 o Bóveda).'
    return
  }

  $pk = $room.poker
  $pk.handNum++
  $pk.deck = @(New-ShuffledDeck $pk.handNum)
  $pk.deckIdx = 0
  $pk.community = New-Object System.Collections.ArrayList
  $pk.pot = 0
  $pk.currentBet = 0
  $pk.winnerIds = @()
  $pk.lastAward = $null
  $pk.autoNextAt = 0
  $pk.dealerIdx = ($pk.dealerIdx + 1) % $cnt
  while ($room.players[$pk.dealerIdx].balance -lt 20) {
    $pk.dealerIdx = ($pk.dealerIdx + 1) % $cnt
  }

  foreach ($p in $room.players) {
    $p.bet = 0
    $p.totalCommitted = 0
    $p.handName = ''
    if ($p.balance -lt 20) {
      $p.cards = @()
      $p.folded = $true
      $p.allIn = $false
      $p.acted = $true
      $p.lastAction = 'Sin fichas'
    } else {
      $c1 = Pop-Card $pk
      $c2 = Pop-Card $pk
      $p.cards = @($c1, $c2)
      $p.folded = $false
      $p.allIn = $false
      $p.acted = $false
      $p.lastAction = ''
    }
  }

  $sbIdx = if ($eligible.Count -eq 2) { $pk.dealerIdx } else { Get-NextNonFoldedIdx $room $pk.dealerIdx }
  $bbIdx = Get-NextNonFoldedIdx $room $sbIdx

  $sbAmt = Poker-Deduct $room $room.players[$sbIdx] 10
  $room.players[$sbIdx].lastAction = "Ciega peq. $sbAmt €"
  $bbAmt = Poker-Deduct $room $room.players[$bbIdx] 20
  $room.players[$bbIdx].lastAction = "Ciega gde. $bbAmt €"

  $pk.currentBet = [Math]::Max($room.players[$sbIdx].bet, $room.players[$bbIdx].bet)
  $pk.turnIdx = Get-NextNonFoldedIdx $room $bbIdx
  $pk.turnDeadline = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + 15000
  $pk.autoDealAt = 0
  $pk.stage = 'preflop'
  $pk.statusMsg = "Mano #$($pk.handNum): turno de $($room.players[$pk.turnIdx].name)."
  $pk.dealerSpeech = 'Cartas repartidas. ¡Suerte a todos!'
}

function Resolve-PokerByFold($room, $winner) {
  $pk = $room.poker
  $pk.stage = 'showdown'
  $pk.turnDeadline = 0
  $eligibleNext = @($room.players | Where-Object { $_.balance -ge 20 }).Count
  $pk.autoDealAt = if ($eligibleNext -ge 2) { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + 4500 } else { 0 }
  $won = $pk.pot
  $res = Credit-PlayerPayout $winner $won ([int]$winner.totalCommitted) ([bool]$winner.autoVaultPoker)
  $pk.winnerIds = @($winner.id)
  $pk.lastAward = @{ winnerIds = @($winner.id); amount = $won }
  if ($room.mode -eq 'poker-2v2' -and $winner.team) {
    $pk.teamScores[$winner.team] = [int]$pk.teamScores[$winner.team] + 1
  }
  $vMsg = if ($res.toVault -gt 0) { " (+$($res.toVault) € a Bóveda)" } else { '' }
  $pk.statusMsg = "¡$($winner.name) gana el bote de $won € por retirada$vMsg!"
  $pk.dealerSpeech = if ($res.toVault -gt 0) { "¡Gana $($winner.name)! $($res.toVault) € guardados en Bóveda." } else { "¡Gana $($winner.name)! Aquí tienes $won €." }
  Add-RoomChat $room 'Crupier' "$($winner.name) gana $won € por retirada$vMsg." $true
}

function Resolve-PokerShowdown($room) {
  $pk = $room.poker
  $pk.stage = 'showdown'
  $pk.turnDeadline = 0
  $eligibleNext = @($room.players | Where-Object { $_.balance -ge 20 }).Count
  $pk.autoDealAt = if ($eligibleNext -ge 2) { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + 4500 } else { 0 }
  $contenders = @($room.players | Where-Object { -not $_.folded })
  $evalMap = @{}
  $evals = @()
  foreach ($p in $contenders) {
    $all = @($p.cards) + @($pk.community)
    $hand = Evaluate-BestHand $all
    $p.handName = if ($hand) { $hand.name } else { '' }
    $entry = @{ player = $p; hand = $hand }
    $evals += $entry
    $evalMap[$p.id] = $entry
  }
  for ($i = 0; $i -lt $evals.Count - 1; $i++) {
    for ($j = $i + 1; $j -lt $evals.Count; $j++) {
      if ((Compare-Tuples $evals[$j].hand.tuple $evals[$i].hand.tuple) -gt 0) {
        $tmp = $evals[$i]; $evals[$i] = $evals[$j]; $evals[$j] = $tmp
      }
    }
  }

  $commitments = @{}
  foreach ($p in $room.players) {
    $commitments[$p.id] = [Math]::Max(0, [int]$p.totalCommitted)
  }
  $levels = @($commitments.Values | Where-Object { $_ -gt 0 } | Sort-Object -Unique)

  $winningsById = @{}
  $refundsById = @{}
  foreach ($p in $room.players) {
    $winningsById[$p.id] = 0
    $refundsById[$p.id] = 0
  }

  $prevLevel = 0
  $contestedPotTotal = 0
  foreach ($lvl in $levels) {
    $slice = $lvl - $prevLevel
    $prevLevel = $lvl
    if ($slice -le 0) { continue }
    $contributors = @($room.players | Where-Object { $commitments[$_.id] -ge $lvl })
    $potSlice = $slice * $contributors.Count
    $eligible = @($contributors | Where-Object { -not $_.folded })
    if ($eligible.Count -eq 0) { continue }
    if ($eligible.Count -eq 1) {
      $sole = $eligible[0]
      $refundsById[$sole.id] += $potSlice
      continue
    }
    $contestedPotTotal += $potSlice
    $potEvals = @($eligible | ForEach-Object { $evalMap[$_.id] })
    for ($i = 0; $i -lt $potEvals.Count - 1; $i++) {
      for ($j = $i + 1; $j -lt $potEvals.Count; $j++) {
        if ((Compare-Tuples $potEvals[$j].hand.tuple $potEvals[$i].hand.tuple) -gt 0) {
          $tmp = $potEvals[$i]; $potEvals[$i] = $potEvals[$j]; $potEvals[$j] = $tmp
        }
      }
    }
    $bestT = $potEvals[0].hand.tuple
    $potWinners = @($potEvals | Where-Object { (Compare-Tuples $_.hand.tuple $bestT) -eq 0 })
    $share = [int][Math]::Floor($potSlice / $potWinners.Count)
    $rem = $potSlice - ($share * $potWinners.Count)
    foreach ($pw in $potWinners) {
      $prize = $share + $(if ($rem -gt 0) { 1 } else { 0 })
      if ($rem -gt 0) { $rem-- }
      $winningsById[$pw.player.id] += $prize
    }
  }

  $refundNotes = @()
  $winIds = @()
  $winNames = @()
  foreach ($p in $room.players) {
    $refAmt = [int]$refundsById[$p.id]
    if ($refAmt -gt 0) {
      $p.balance += $refAmt
      $refundNotes += "$($p.name) (+$refAmt € devueltos)"
    }
    $wonAmt = [int]$winningsById[$p.id]
    if ($wonAmt -gt 0) {
      $stakedContested = [Math]::Max(0, $commitments[$p.id] - $refAmt)
      [void](Credit-PlayerPayout $p $wonAmt $stakedContested ([bool]$p.autoVaultPoker))
      $winIds += $p.id
      $winNames += "$($p.name) ($wonAmt €)"
    }
  }

  if ($winIds.Count -eq 0 -and $evals.Count -gt 0) {
    $winIds = @($evals[0].player.id)
    $winNames = @($evals[0].player.name)
  }

  $displayAward = if ($contestedPotTotal -gt 0) { $contestedPotTotal } else { $pk.pot }
  $pk.winnerIds = $winIds
  $pk.lastAward = @{ winnerIds = $winIds; amount = $displayAward }
  if ($room.mode -eq 'poker-2v2' -and $winIds.Count -gt 0) {
    $firstWin = $room.players | Where-Object { $_.id -eq $winIds[0] } | Select-Object -First 1
    if ($firstWin -and $firstWin.team) {
      $pk.teamScores[$firstWin.team] = [int]$pk.teamScores[$firstWin.team] + 1
    }
  }
  $namesStr = $winNames -join ' y '
  $refSuffix = if ($refundNotes.Count -gt 0) { " Sin igualar: $($refundNotes -join ', ')." } else { '' }
  $pk.statusMsg = "¡Gana $namesStr ($($evals[0].hand.name))!$refSuffix"
  $pk.dealerSpeech = "¡Enhorabuena! Bote repartido: $displayAward €."
  Add-RoomChat $room 'Crupier' "$namesStr gana ($($evals[0].hand.name)).$refSuffix" $true
}

function Advance-PokerStage($room) {
  $pk = $room.poker
  foreach ($p in $room.players) {
    $p.bet = 0
    $p.acted = $false
    if (-not $p.folded -and -not $p.allIn) { $p.lastAction = '' }
  }
  $pk.currentBet = 0

  if ($pk.stage -eq 'preflop') {
    $pk.stage = 'flop'
    [void]$pk.community.Add((Pop-Card $pk))
    [void]$pk.community.Add((Pop-Card $pk))
    [void]$pk.community.Add((Pop-Card $pk))
    $pk.dealerSpeech = 'Repartiendo el Flop...'
  } elseif ($pk.stage -eq 'flop') {
    $pk.stage = 'turn'
    [void]$pk.community.Add((Pop-Card $pk))
    $pk.dealerSpeech = 'Carta del Turn sobre el tapete.'
  } elseif ($pk.stage -eq 'turn') {
    $pk.stage = 'river'
    [void]$pk.community.Add((Pop-Card $pk))
    $pk.dealerSpeech = 'Última carta: el River.'
  } elseif ($pk.stage -eq 'river') {
    Resolve-PokerShowdown $room
    return
  }

  $canActCount = @($room.players | Where-Object { Poker-CanAct $_ }).Count
  if ($canActCount -lt 2) {
    $pk.autoNextAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + 850
    return
  }

  $first = ($pk.dealerIdx + 1) % $room.players.Count
  $guard = 0
  while (-not (Poker-CanAct $room.players[$first]) -and $guard -lt ($room.players.Count + 1)) {
    $first = ($first + 1) % $room.players.Count
    $guard++
  }
  $pk.turnIdx = $first
  $pk.turnDeadline = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + 15000
  $pk.statusMsg = "Turno de $($room.players[$first].name)."
}

function Handle-PokerMove($room, $player, $payload) {
  $pk = $room.poker
  if ($pk.stage -eq 'idle' -or $pk.stage -eq 'showdown') { return }
  if ($room.players[$pk.turnIdx].id -ne $player.id -or -not (Poker-CanAct $player)) { return }

  $toCall = [Math]::Max(0, $pk.currentBet - $player.bet)
  $move = $payload.move
  $extra = $payload.extra

  if ($move -eq 'fold') {
    $player.folded = $true
    $player.acted = $true
    $player.lastAction = 'Retirado'
  } elseif ($move -eq 'call') {
    $paid = Poker-Deduct $room $player $toCall
    $player.acted = $true
    if ($toCall -eq 0) { $player.lastAction = 'Pasa' }
    elseif ($player.allIn) { $player.lastAction = 'All-In' }
    else { $player.lastAction = "Iguala $paid €" }
  } elseif ($move -eq 'raise') {
    $add = if ($extra -eq 'allin') { $player.balance } else { $toCall + [Math]::Max(20, [int]$extra) }
    $paid = Poker-Deduct $room $player $add
    if ($player.bet -gt $pk.currentBet) {
      $pk.currentBet = $player.bet
      foreach ($p in $room.players) {
        if ($p.id -ne $player.id -and (Poker-CanAct $p)) { $p.acted = $false }
      }
    }
    $player.acted = $true
    $player.lastAction = if ($player.allIn) { "All-In ($paid €)" } else { "Sube a $($player.bet) €" }
  }

  $active = @($room.players | Where-Object { -not $_.folded })
  if ($active.Count -eq 1) {
    Resolve-PokerByFold $room $active[0]
    return
  }

  $roundDone = $true
  foreach ($p in $active) {
    if (-not ($p.allIn -or ($p.acted -and $p.bet -eq $pk.currentBet))) {
      $roundDone = $false
      break
    }
  }
  if ($roundDone) {
    Advance-PokerStage $room
    return
  }

  $next = ($pk.turnIdx + 1) % $room.players.Count
  $guard = 0
  while (-not (Poker-CanAct $room.players[$next]) -and $guard -lt ($room.players.Count + 1)) {
    $next = ($next + 1) % $room.players.Count
    $guard++
  }
  $pk.turnIdx = $next
  $pk.turnDeadline = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + 15000
  $pk.statusMsg = "Turno de $($room.players[$next].name)."
}

function Sanitize-Room($room, $viewerId) {
  Update-RoomTimers $room
  $isShowdown = $room.poker.stage -eq 'showdown'

  $pList = @()
  foreach ($p in $room.players) {
    $reveal = ($p.id -eq $viewerId) -or ($isShowdown -and -not $p.folded)
    $cardsOut = @()
    if ($p.cards.Count -gt 0) {
      $cardsOut = if ($reveal) { @($p.cards) } else { @('BACK', 'BACK') }
    }
    $rSum = 0
    foreach ($kv in $p.rouletteBets.GetEnumerator()) { $rSum += $kv.Value.amount }

    $pList += @{
      id = $p.id
      name = $p.name
      avatarImg = if ($p.avatarImg) { "$($p.avatarImg)" } else { '' }
      seatIndex = $p.seatIndex
      team = $p.team
      balance = $p.balance
      cards = $cardsOut
      bet = $p.bet
      folded = $p.folded
      allIn = $p.allIn
      acted = $p.acted
      lastAction = $p.lastAction
      handName = if ($reveal) { $p.handName } else { '' }
      rouletteTotalBet = $rSum
      rouletteBets = $p.rouletteBets
    }
  }

  $viewer = $room.players | Where-Object { $_.id -eq $viewerId } | Select-Object -First 1

  $nowS = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $turnSec = if ($room.poker.stage -ne 'idle' -and $room.poker.stage -ne 'showdown' -and $room.poker.turnDeadline -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.turnDeadline - $nowS) / 1000.0))
  } else { 0 }
  $dealSec = if ($room.poker.stage -eq 'showdown' -and $room.poker.autoDealAt -gt 0) {
    [Math]::Max(0, [int][Math]::Ceiling(($room.poker.autoDealAt - $nowS) / 1000.0))
  } else { 0 }

  return @{
    code = $room.code
    mode = $room.mode
    maxPlayers = $room.maxPlayers
    hostId = $room.hostId
    fourColorDeck = if ($null -ne $room.fourColorDeck) { [bool]$room.fourColorDeck } else { $true }
    youId = $viewerId
    youVault = if ($null -ne $viewer) { [int]$viewer.vault } else { 0 }
    youBonusClaimsUsed = if ($null -ne $viewer) { [int]$viewer.bonusClaimsUsed } else { 0 }
    youBonusClaimDate = if ($null -ne $viewer -and $viewer.bonusClaimDate) { "$($viewer.bonusClaimDate)" } else { (Get-Date).ToString('yyyy-MM-dd') }
    youLastBonusClaimAt = if ($null -ne $viewer) { [long]$viewer.lastBonusClaimAt } else { 0 }
    youAutoVaultPoker = if ($null -ne $viewer) { [bool]$viewer.autoVaultPoker } else { $true }
    youAutoVaultRoulette = if ($null -ne $viewer) { [bool]$viewer.autoVaultRoulette } else { $true }
    players = $pList
    poker = @{
      handNum = $room.poker.handNum
      dealerIdx = $room.poker.dealerIdx
      stage = $room.poker.stage
      pot = $room.poker.pot
      currentBet = $room.poker.currentBet
      turnIdx = $room.poker.turnIdx
      turnSecondsLeft = $turnSec
      autoDealSecondsLeft = $dealSec
      community = @($room.poker.community)
      statusMsg = $room.poker.statusMsg
      dealerSpeech = $room.poker.dealerSpeech
      winnerIds = @($room.poker.winnerIds)
      lastAward = $room.poker.lastAward
      teamScores = $room.poker.teamScores
    }
    lastGift = $room.lastGift
    lastThrow = $room.lastThrow
    roulette = @{
      spinId = $room.roulette.spinId
      spinning = $room.roulette.spinning
      winningNumber = $room.roulette.winningNumber
      winIdx = $room.roulette.winIdx
      history = @($room.roulette.history)
      statusMsg = $room.roulette.statusMsg
    }
    chat = @($room.chat)
  }
}

function Send-Json($ctx, [int]$status, $obj) {
  $json = ($obj | ConvertTo-Json -Depth 10 -Compress)
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
  $ctx.Response.StatusCode = $status
  $ctx.Response.ContentType = 'application/json; charset=utf-8'
  $ctx.Response.AddHeader('Cache-Control', 'no-store')
  $ctx.Response.ContentLength64 = $bytes.Length
  $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
  $ctx.Response.Close()
}

function Read-Body($ctx) {
  $reader = New-Object System.IO.StreamReader($ctx.Request.InputStream, [System.Text.Encoding]::UTF8)
  $raw = $reader.ReadToEnd()
  if ([string]::IsNullOrWhiteSpace($raw)) { return @{} }
  return ($raw | ConvertFrom-Json)
}

try {
  while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    try {
    $path = $ctx.Request.Url.AbsolutePath

    if ($path -eq '/api/health') {
      Send-Json $ctx 200 @{ ok = $true; engine = 'powershell'; rooms = $script:Rooms.Count; accounts = $script:Accounts.Count }
      continue
    }

    if ($path -eq '/api/leaderboard' -and $ctx.Request.HttpMethod -eq 'GET') {
      $lb = @($script:Accounts.Values | ForEach-Object {
        @{
          username = $_.username
          displayName = $_.displayName
          avatarImg = $_.avatarImg
          balance = [int]$_.balance
          vault = [int]$_.vault
          total = [int]$_.balance + [int]$_.vault
        }
      } | Sort-Object -Property total -Descending | Select-Object -First 20)
      Send-Json $ctx 200 @{ ok = $true; leaderboard = $lb }
      continue
    }

    if ($path -eq '/api/wins/announce' -and $ctx.Request.HttpMethod -eq 'POST') {
      $body = Read-Body $ctx
      $wName = if ($body.name) { "$($body.name)".Trim() } else { 'Jugador' }
      if ($wName.Length -gt 18) { $wName = $wName.Substring(0,18) }
      $wAmt = [Math]::Max(0, [int]$body.amount)
      $wGame = if ($body.game) { "$($body.game)".Trim() } else { 'Casino' }
      if ($wAmt -ge 10000) {
        $entry = @{
          id = [Guid]::NewGuid().ToString('N').Substring(0,10)
          name = $wName
          amount = $wAmt
          game = $wGame
          ts = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        }
        [void]$script:GlobalWins.Add($entry)
        while ($script:GlobalWins.Count -gt 12) { $script:GlobalWins.RemoveAt(0) }
      }
      Send-Json $ctx 200 @{ ok = $true }
      continue
    }

    if ($path -eq '/api/online') {
      $nowOn = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
      if ($ctx.Request.HttpMethod -eq 'POST') {
        $body = Read-Body $ctx
        $sid = if ($body.sessionId) { "$($body.sessionId)".Trim() } else { '' }
        $onName = if ($body.name) { "$($body.name)".Trim() } else { 'Jugador' }
        if ($onName.Length -gt 18) { $onName = $onName.Substring(0,18) }
        if (-not [string]::IsNullOrWhiteSpace($sid)) {
          $script:OnlineUsers[$sid] = @{ name = $onName; roomCode = "$($body.roomCode)"; lastSeen = $nowOn }
        }
      }
      $stale = @($script:OnlineUsers.Keys | Where-Object { ($nowOn - $script:OnlineUsers[$_].lastSeen) -gt 45000 })
      foreach ($sk in $stale) { $script:OnlineUsers.Remove($sk) }
      $listOut = @()
      $seenNames = @{}
      foreach ($r in $script:Rooms.Values) {
        foreach ($rp in $r.players) {
          $k = "$($rp.name)".ToLowerInvariant()
          if (-not $seenNames.ContainsKey($k)) {
            $seenNames[$k] = $true
            $listOut += @{ name = $rp.name; inRoom = $true; roomCode = $r.code }
          }
        }
      }
      foreach ($u in $script:OnlineUsers.Values) {
        $k = "$($u.name)".ToLowerInvariant()
        if (-not $seenNames.ContainsKey($k)) {
          $seenNames[$k] = $true
          $listOut += @{ name = $u.name; inRoom = (-not [string]::IsNullOrWhiteSpace($u.roomCode)); roomCode = $u.roomCode }
        }
      }
      Send-Json $ctx 200 @{ ok = $true; count = $listOut.Count; players = $listOut; wins = @($script:GlobalWins) }
      continue
    }

    if ($path -eq '/api/account/register' -and $ctx.Request.HttpMethod -eq 'POST') {
      $body = Read-Body $ctx
      $rawUser = "$($body.username)".Trim()
      $pass = "$($body.password)"
      if ($rawUser.Length -lt 3 -or $rawUser.Length -gt 18) {
        Send-Json $ctx 400 @{ error = 'El usuario debe tener entre 3 y 18 caracteres.' }; continue
      }
      if ($pass.Length -lt 4) {
        Send-Json $ctx 400 @{ error = 'La contraseña debe tener al menos 4 caracteres.' }; continue
      }
      $key = $rawUser.ToLowerInvariant()
      if ($script:Accounts.ContainsKey($key)) {
        Send-Json $ctx 409 @{ error = 'Ese usuario ya existe. Inicia sesión con tu contraseña.' }; continue
      }
      $disp = if ($body.displayName) { "$($body.displayName)".Trim() } else { $rawUser }
      if ($disp.Length -gt 18) { $disp = $disp.Substring(0, 18) }
      if ([string]::IsNullOrWhiteSpace($disp)) { $disp = $rawUser }
      $todayKey = (Get-Date).ToString('yyyy-MM-dd')
      $tok = [Guid]::NewGuid().ToString('N')
      $acc = @{
        username = $rawUser
        passHash = New-PasswordHash $pass
        authToken = $tok
        displayName = $disp
        avatarImg = Sanitize-AvatarImg $body.avatarImg
        balance = 20000
        vault = 0
        bonusClaimsUsed = 0
        bonusClaimDate = $todayKey
        lastBonusClaimAt = 0
        autoVaultPoker = if ($null -ne $body.autoVaultPoker) { [bool]$body.autoVaultPoker } else { $true }
        autoVaultRoulette = if ($null -ne $body.autoVaultRoulette) { [bool]$body.autoVaultRoulette } else { $true }
        updatedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
      }
      $script:Accounts[$key] = $acc
      Save-AccountsDisk
      Send-Json $ctx 200 @{ ok = $true; token = $tok; account = (Get-PublicAccount $acc) }
      continue
    }

    if ($path -eq '/api/account/login' -and $ctx.Request.HttpMethod -eq 'POST') {
      $body = Read-Body $ctx
      $rawUser = "$($body.username)".Trim()
      $pass = "$($body.password)"
      $key = $rawUser.ToLowerInvariant()
      if ([string]::IsNullOrWhiteSpace($key) -or -not $script:Accounts.ContainsKey($key)) {
        Send-Json $ctx 401 @{ error = 'Usuario o contraseña incorrectos.' }; continue
      }
      $acc = $script:Accounts[$key]
      if (-not (Test-PasswordHash $pass $acc.passHash)) {
        Send-Json $ctx 401 @{ error = 'Usuario o contraseña incorrectos.' }; continue
      }
      $tok = [Guid]::NewGuid().ToString('N')
      $acc.authToken = $tok
      $todayKey = (Get-Date).ToString('yyyy-MM-dd')
      if ($acc.bonusClaimDate -ne $todayKey) {
        $acc.bonusClaimDate = $todayKey
        $acc.bonusClaimsUsed = 0
      }
      Save-AccountsDisk
      Send-Json $ctx 200 @{ ok = $true; token = $tok; account = (Get-PublicAccount $acc) }
      continue
    }

    if ($path -eq '/api/account/me' -and $ctx.Request.HttpMethod -eq 'GET') {
      $rawUser = "$($ctx.Request.QueryString['username'])".Trim()
      $tok = "$($ctx.Request.QueryString['token'])".Trim()
      $key = $rawUser.ToLowerInvariant()
      if ([string]::IsNullOrWhiteSpace($key) -or -not $script:Accounts.ContainsKey($key)) {
        Send-Json $ctx 401 @{ error = 'Sesión no válida.' }; continue
      }
      $acc = $script:Accounts[$key]
      if ([string]::IsNullOrWhiteSpace($tok) -or $acc.authToken -ne $tok) {
        Send-Json $ctx 401 @{ error = 'Sesión caducada.' }; continue
      }
      $todayKey = (Get-Date).ToString('yyyy-MM-dd')
      if ($acc.bonusClaimDate -ne $todayKey) {
        $acc.bonusClaimDate = $todayKey
        $acc.bonusClaimsUsed = 0
        Save-AccountsDisk
      }
      Send-Json $ctx 200 @{ ok = $true; account = (Get-PublicAccount $acc) }
      continue
    }

    if ($path -eq '/api/account/sync' -and $ctx.Request.HttpMethod -eq 'POST') {
      $body = Read-Body $ctx
      $rawUser = "$($body.username)".Trim()
      $tok = "$($body.token)".Trim()
      $key = $rawUser.ToLowerInvariant()
      if ([string]::IsNullOrWhiteSpace($key) -or -not $script:Accounts.ContainsKey($key)) {
        Send-Json $ctx 401 @{ error = 'Cuenta no encontrada.' }; continue
      }
      $acc = $script:Accounts[$key]
      if ([string]::IsNullOrWhiteSpace($tok) -or $acc.authToken -ne $tok) {
        Send-Json $ctx 401 @{ error = 'Sesión no válida.' }; continue
      }
      if ($body.displayName) {
        $dn = "$($body.displayName)".Trim()
        if ($dn.Length -gt 18) { $dn = $dn.Substring(0, 18) }
        if (-not [string]::IsNullOrWhiteSpace($dn)) { $acc.displayName = $dn }
      }
      if ($null -ne $body.avatarImg) { $acc.avatarImg = Sanitize-AvatarImg $body.avatarImg }
      if ($null -ne $body.balance) { $acc.balance = [Math]::Max(0, [int]$body.balance) }
      if ($null -ne $body.vault) { $acc.vault = [Math]::Max(0, [int]$body.vault) }
      $todayKey = (Get-Date).ToString('yyyy-MM-dd')
      $sameDay = (-not $body.bonusClaimDate) -or ("$($body.bonusClaimDate)" -eq $todayKey)
      $acc.bonusClaimDate = $todayKey
      if ($sameDay -and $null -ne $body.bonusClaimsUsed) {
        $acc.bonusClaimsUsed = [Math]::Max(0, [Math]::Min(25, [int]$body.bonusClaimsUsed))
      } elseif (-not $sameDay) {
        $acc.bonusClaimsUsed = 0
      }
      if ($null -ne $body.lastBonusClaimAt) { $acc.lastBonusClaimAt = [long]$body.lastBonusClaimAt }
      if ($null -ne $body.autoVaultPoker) { $acc.autoVaultPoker = [bool]$body.autoVaultPoker }
      if ($null -ne $body.autoVaultRoulette) { $acc.autoVaultRoulette = [bool]$body.autoVaultRoulette }
      $acc.updatedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
      Save-AccountsDisk
      Send-Json $ctx 200 @{ ok = $true; account = (Get-PublicAccount $acc) }
      continue
    }

    if ($path -eq '/api/rooms/create' -and $ctx.Request.HttpMethod -eq 'POST') {
      $body = Read-Body $ctx
      $mode = if (@('poker-1v1','poker-2v2','poker-5p','poker-sng','roulette') -contains $body.mode) { $body.mode } else { 'poker-1v1' }
      $code = New-RoomCode
      $maxP = if ($mode -eq 'poker-1v1') { 2 } elseif ($mode -eq 'poker-2v2') { 4 } elseif ($mode -eq 'poker-5p' -or $mode -eq 'poker-sng') { 5 } else { 6 }
      $playerId = 'p_' + ([Guid]::NewGuid().ToString('N').Substring(0,8))
      $tok = [Guid]::NewGuid().ToString('N').Substring(0,16)
      $pName = if ($body.playerName) { "$($body.playerName)".Trim() } else { 'Jugador 1' }
      if ($pName.Length -gt 18) { $pName = $pName.Substring(0,18) }
      $bal = if ($null -ne $body.balance) { [Math]::Max(0, [int]$body.balance) } else { 1000 }
      $vlt = if ($null -ne $body.vault) { [Math]::Max(0, [int]$body.vault) } else { 0 }
      $todayKey = (Get-Date).ToString('yyyy-MM-dd')
      $sameDay = (-not $body.bonusClaimDate) -or ("$($body.bonusClaimDate)" -eq $todayKey)
      $clm = if ($sameDay -and $null -ne $body.bonusClaimsUsed) { [Math]::Max(0, [Math]::Min(25, [int]$body.bonusClaimsUsed)) } else { 0 }
      $lcl = if ($null -ne $body.lastBonusClaimAt) { [long]$body.lastBonusClaimAt } else { 0 }
      $avPoker = if ($null -ne $body.autoVaultPoker) { [bool]$body.autoVaultPoker } else { $true }
      $avRoul = if ($null -ne $body.autoVaultRoulette) { [bool]$body.autoVaultRoulette } else { $true }
      $fcDeck = if ($null -ne $body.fourColorDeck) { [bool]$body.fourColorDeck } else { $true }
      $avImg = Sanitize-AvatarImg $body.avatarImg
      $accKey = ''
      if ($body.accountUsername -and $body.accountToken) {
        $candKey = "$($body.accountUsername)".Trim().ToLowerInvariant()
        if ($script:Accounts.ContainsKey($candKey) -and $script:Accounts[$candKey].authToken -eq "$($body.accountToken)") {
          $accKey = $candKey
        }
      }

      $hostPlayer = @{
        id = $playerId; token = $tok; name = $pName; avatarImg = $avImg; accountKey = $accKey; seatIndex = 0
        team = $(if ($mode -eq 'poker-2v2') { 'A' } else { $null })
        balance = $bal; vault = $vlt; bonusClaimsUsed = $clm; bonusClaimDate = $todayKey; lastBonusClaimAt = $lcl
        autoVaultPoker = $avPoker; autoVaultRoulette = $avRoul; totalCommitted = 0
        cards = @(); bet = 0; folded = $false; allIn = $false
        acted = $false; lastAction = ''; handName = ''; rouletteBets = @{}
      }
      $playersArr = New-Object System.Collections.ArrayList
      [void]$playersArr.Add($hostPlayer)

      $room = @{
        code = $code; mode = $mode; maxPlayers = $maxP; hostId = $playerId; fourColorDeck = $fcDeck
        players = $playersArr
        poker = @{
          handNum = 0; dealerIdx = 0; stage = 'idle'; pot = 0; currentBet = 0; turnIdx = 0
          deck = $null; community = (New-Object System.Collections.ArrayList)
          statusMsg = 'Comparte el código de sala para que se unan tus amigos.'
          dealerSpeech = 'Esperando jugadores para repartir cartas.'
          winnerIds = @(); lastAward = $null; autoNextAt = 0; turnDeadline = 0; autoDealAt = 0
          teamScores = @{ A = 0; B = 0 }
        }
        roulette = @{
          spinId = 0; spinning = $false; spinEndsAt = 0; winningNumber = $null; winIdx = $null
          history = (New-Object System.Collections.ArrayList)
          statusMsg = 'Mesa compartida lista. Todos apuestan sobre la misma tirada.'
        }
        chat = (New-Object System.Collections.ArrayList)
      }
      Add-RoomChat $room 'Crupier' "Sala $code lista. ¡Suerte en la mesa!" $true
      $script:Rooms[$code] = $room
      Send-Json $ctx 200 @{ code = $code; playerId = $playerId; token = $tok; state = (Sanitize-Room $room $playerId) }
      continue
    }

    if ($path -eq '/api/rooms/join' -and $ctx.Request.HttpMethod -eq 'POST') {
      $body = Read-Body $ctx
      $code = "$($body.code)".Trim().ToUpperInvariant()
      if (-not $script:Rooms.ContainsKey($code)) {
        Send-Json $ctx 404 @{ error = 'Sala no encontrada. Comprueba el código.' }
        continue
      }
      $room = $script:Rooms[$code]
      if ($room.players.Count -ge $room.maxPlayers) {
        Send-Json $ctx 400 @{ error = 'La sala ya está completa.' }
        continue
      }
      $playerId = 'p_' + ([Guid]::NewGuid().ToString('N').Substring(0,8))
      $tok = [Guid]::NewGuid().ToString('N').Substring(0,16)
      $seatIdx = $room.players.Count
      $pName = if ($body.playerName) { "$($body.playerName)".Trim() } else { "Jugador $($seatIdx + 1)" }
      if ($pName.Length -gt 18) { $pName = $pName.Substring(0,18) }
      $bal = if ($null -ne $body.balance) { [Math]::Max(0, [int]$body.balance) } else { 1000 }
      $vlt = if ($null -ne $body.vault) { [Math]::Max(0, [int]$body.vault) } else { 0 }
      $todayKeyJ = (Get-Date).ToString('yyyy-MM-dd')
      $sameDayJ = (-not $body.bonusClaimDate) -or ("$($body.bonusClaimDate)" -eq $todayKeyJ)
      $clm = if ($sameDayJ -and $null -ne $body.bonusClaimsUsed) { [Math]::Max(0, [Math]::Min(25, [int]$body.bonusClaimsUsed)) } else { 0 }
      $lcl = if ($null -ne $body.lastBonusClaimAt) { [long]$body.lastBonusClaimAt } else { 0 }
      $avPoker = if ($null -ne $body.autoVaultPoker) { [bool]$body.autoVaultPoker } else { $true }
      $avRoul = if ($null -ne $body.autoVaultRoulette) { [bool]$body.autoVaultRoulette } else { $true }
      $avImgJ = Sanitize-AvatarImg $body.avatarImg
      $accKeyJ = ''
      if ($body.accountUsername -and $body.accountToken) {
        $candKeyJ = "$($body.accountUsername)".Trim().ToLowerInvariant()
        if ($script:Accounts.ContainsKey($candKeyJ) -and $script:Accounts[$candKeyJ].authToken -eq "$($body.accountToken)") {
          $accKeyJ = $candKeyJ
        }
      }
      $inMiddle = ($room.poker.stage -ne 'idle' -and $room.poker.stage -ne 'showdown')

      $newPlayer = @{
        id = $playerId; token = $tok; name = $pName; avatarImg = $avImgJ; accountKey = $accKeyJ; seatIndex = $seatIdx
        team = $(if ($room.mode -eq 'poker-2v2') { if ($seatIdx % 2 -eq 0) { 'A' } else { 'B' } } else { $null })
        balance = $bal; vault = $vlt; bonusClaimsUsed = $clm; bonusClaimDate = $todayKeyJ; lastBonusClaimAt = $lcl
        autoVaultPoker = $avPoker; autoVaultRoulette = $avRoul; totalCommitted = 0
        cards = @(); bet = 0; folded = $inMiddle; allIn = $false
        acted = $true; lastAction = $(if ($inMiddle) { 'Entró en mitad de mano' } else { 'Listo' })
        handName = ''; rouletteBets = @{}
      }
      [void]$room.players.Add($newPlayer)
      $room.poker.statusMsg = "$pName se ha unido a la sala ($($room.players.Count)/$($room.maxPlayers))."
      $room.roulette.statusMsg = "$pName se ha unido a la mesa compartida."
      Add-RoomChat $room 'Crupier' "$pName se unió a la mesa." $true
      Send-Json $ctx 200 @{ code = $code; playerId = $playerId; token = $tok; state = (Sanitize-Room $room $playerId) }
      continue
    }

    if ($path -eq '/api/rooms/state' -and $ctx.Request.HttpMethod -eq 'GET') {
      $code = "$($ctx.Request.QueryString['code'])".Trim().ToUpperInvariant()
      $playerId = "$($ctx.Request.QueryString['pid'])"
      $tok = "$($ctx.Request.QueryString['token'])"
      if (-not $script:Rooms.ContainsKey($code)) { Send-Json $ctx 404 @{ error = 'Sala no encontrada' }; continue }
      $room = $script:Rooms[$code]
      $player = $room.players | Where-Object { $_.id -eq $playerId -and $_.token -eq $tok } | Select-Object -First 1
      if ($null -eq $player) { Send-Json $ctx 403 @{ error = 'No autorizado' }; continue }
      Send-Json $ctx 200 @{ state = (Sanitize-Room $room $playerId) }
      continue
    }

    if ($path -eq '/api/rooms/action' -and $ctx.Request.HttpMethod -eq 'POST') {
      $body = Read-Body $ctx
      $code = "$($body.code)".Trim().ToUpperInvariant()
      if (-not $script:Rooms.ContainsKey($code)) { Send-Json $ctx 404 @{ error = 'Sala no encontrada' }; continue }
      $room = $script:Rooms[$code]
      $player = $room.players | Where-Object { $_.id -eq $body.playerId -and $_.token -eq $body.token } | Select-Object -First 1
      if ($null -eq $player) { Send-Json $ctx 403 @{ error = 'Sesión no válida' }; continue }

      Update-RoomTimers $room
      $act = $body.action
      $pl = $body.payload

      if ($act -eq 'claim_bonus') {
        $todayNow = (Get-Date).ToString('yyyy-MM-dd')
        if ($player.bonusClaimDate -ne $todayNow) {
          $player.bonusClaimDate = $todayNow
          $player.bonusClaimsUsed = 0
        }
        $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        if (($nowMs - $player.lastBonusClaimAt) -ge 300000) {
          $player.balance += 5000
          $player.bonusClaimsUsed += 1
          $player.lastBonusClaimAt = $nowMs
        }
      } elseif ($act -eq 'vault_move') {
        $dir = "$($pl.direction)"
        $rawAmt = [Math]::Max(0, [int]$pl.amount)
        if ($dir -eq 'toVault' -and $rawAmt -gt 0) {
          $moved = [Math]::Min($player.balance, $rawAmt)
          $player.balance -= $moved
          $player.vault += $moved
        } elseif ($dir -eq 'fromVault' -and $rawAmt -gt 0) {
          $moved = [Math]::Min($player.vault, $rawAmt)
          $player.vault -= $moved
          $player.balance += $moved
        }
      } elseif ($act -eq 'set_auto_vault') {
        if ($null -ne $pl.autoVaultPoker) { $player.autoVaultPoker = [bool]$pl.autoVaultPoker }
        if ($null -ne $pl.autoVaultRoulette) { $player.autoVaultRoulette = [bool]$pl.autoVaultRoulette }
      } elseif ($act -eq 'set_four_color') {
        if ($null -ne $pl.fourColorDeck) { $room.fourColorDeck = [bool]$pl.fourColorDeck }
        elseif ($null -ne $pl.enabled) { $room.fourColorDeck = [bool]$pl.enabled }
      } elseif ($act -eq 'update_profile') {
        if ($pl.name) {
          $n = "$($pl.name)".Trim()
          if ($n.Length -gt 18) { $n = $n.Substring(0,18) }
          if (-not [string]::IsNullOrWhiteSpace($n)) { $player.name = $n }
        }
        if ($null -ne $pl.avatarImg) {
          $player.avatarImg = Sanitize-AvatarImg $pl.avatarImg
        }
      } elseif ($act -eq 'leave_room') {
        $pk = $room.poker
        $turnHolderId = if ($pk.turnIdx -lt $room.players.Count) { $room.players[$pk.turnIdx].id } else { $null }
        if ($pk.stage -ne 'idle' -and $pk.stage -ne 'showdown' -and -not $player.folded) {
          if ($turnHolderId -eq $player.id) {
            Handle-PokerMove $room $player @{ move = 'fold' }
          } else {
            $player.folded = $true
            $activeLeft = @($room.players | Where-Object { (-not $_.folded) -and ($_.id -ne $player.id) })
            if ($activeLeft.Count -eq 1) {
              Resolve-PokerByFold $room $activeLeft[0]
            }
          }
        }
        Sync-PlayerToProfile $player
        [void]$room.players.Remove($player)
        if ($room.players.Count -eq 0) {
          $script:Rooms.Remove($code)
          Send-Json $ctx 200 @{ ok = $true }
          continue
        }
        for ($i = 0; $i -lt $room.players.Count; $i++) {
          $room.players[$i].seatIndex = $i
        }
        if ($room.hostId -eq $player.id) { $room.hostId = $room.players[0].id }
        $pk.dealerIdx = $pk.dealerIdx % $room.players.Count
        $newTurn = -1
        if ($turnHolderId -and $turnHolderId -ne $player.id) {
          for ($i = 0; $i -lt $room.players.Count; $i++) {
            if ($room.players[$i].id -eq $turnHolderId) { $newTurn = $i; break }
          }
        }
        $pk.turnIdx = if ($newTurn -ge 0) { $newTurn } else { $pk.turnIdx % $room.players.Count }
        $pk.statusMsg = "$($player.name) ha salido de la sala ($($room.players.Count)/$($room.maxPlayers))."
        $room.roulette.statusMsg = "$($player.name) ha salido de la mesa compartida."
        Add-RoomChat $room 'Crupier' "$($player.name) salió de la sala." $true
        Send-Json $ctx 200 @{ ok = $true }
        continue
      } elseif ($act -eq 'chat_send') {
        Add-RoomChat $room $player.name "$($pl.text)" $false
      } elseif ($act -eq 'send_throwable') {
        $toId = "$($pl.toPlayerId)"
        $emoji = if ($pl.emoji) { "$($pl.emoji)".Trim() } else { '🥧' }
        $targetP = $room.players | Where-Object { $_.id -eq $toId -and $_.id -ne $player.id } | Select-Object -First 1
        if ($null -ne $targetP) {
          $room.lastThrow = @{
            id = [Guid]::NewGuid().ToString('N').Substring(0,10)
            fromId = $player.id
            fromName = $player.name
            toId = $targetP.id
            toName = $targetP.name
            emoji = $emoji
          }
        }
      } elseif ($act -eq 'send_chips') {
        $toId = "$($pl.toPlayerId)"
        $amt = [Math]::Max(1, [int]$pl.amount)
        $targetP = $room.players | Where-Object { $_.id -eq $toId -and $_.id -ne $player.id } | Select-Object -First 1
        if ($null -ne $targetP -and $player.balance -ge $amt) {
          $player.balance -= $amt
          $targetP.balance += $amt
          $room.lastGift = @{
            id = [Guid]::NewGuid().ToString('N').Substring(0,10)
            fromId = $player.id
            fromName = $player.name
            toId = $targetP.id
            toName = $targetP.name
            amount = $amt
          }
          Add-RoomChat $room 'Crupier' "🎁 $($player.name) ha enviado $amt € a $($targetP.name)." $true
        }
      } elseif ($act -eq 'poker_start') {
        Start-PokerHand $room
      } elseif ($act -eq 'poker_act') {
        Handle-PokerMove $room $player $pl
      } elseif ($act -eq 'roulette_bet' -and -not $room.roulette.spinning) {
        $stake = [Math]::Min($player.balance, [Math]::Max(1, [int]$pl.amount))
        if ($stake -gt 0 -and $pl.spotId) {
          $player.balance -= $stake
          $sid = "$($pl.spotId)"
          if (-not $player.rouletteBets.ContainsKey($sid)) {
            $player.rouletteBets[$sid] = @{ id = $sid; label = "$($pl.label)"; numbers = @($pl.numbers); amount = 0 }
          }
          $player.rouletteBets[$sid].amount += $stake
        }
      } elseif ($act -eq 'roulette_unbet' -and -not $room.roulette.spinning) {
        $sid = "$($pl.spotId)"
        if ($player.rouletteBets.ContainsKey($sid)) {
          $b = $player.rouletteBets[$sid]
          $refund = [Math]::Min($b.amount, [Math]::Max(1, [int]$pl.amount))
          $b.amount -= $refund
          $player.balance += $refund
          if ($b.amount -le 0) { $player.rouletteBets.Remove($sid) }
        }
      } elseif ($act -eq 'roulette_clear' -and -not $room.roulette.spinning) {
        $refund = 0
        foreach ($kv in $player.rouletteBets.GetEnumerator()) { $refund += $kv.Value.amount }
        $player.balance += $refund
        $player.rouletteBets = @{}
      } elseif ($act -eq 'roulette_spin' -and -not $room.roulette.spinning) {
        $winIdx = $script:Rng.Next(0, $script:EuroSeq.Count)
        $winNum = $script:EuroSeq[$winIdx]
        $room.roulette.spinId++
        $room.roulette.spinning = $true
        $room.roulette.spinEndsAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + 6500
        $room.roulette.winningNumber = $winNum
        $room.roulette.winIdx = $winIdx
        $room.roulette.statusMsg = "$($player.name) pidió la tirada. ¡No va más!"
      }

      if (@('claim_bonus','vault_move','set_auto_vault','update_profile','send_chips','poker_start','poker_act','roulette_bet','roulette_unbet','roulette_clear','roulette_spin') -contains $act) {
        foreach ($rp in $room.players) { Sync-PlayerToProfile $rp }
      }
      Send-Json $ctx 200 @{ ok = $true; state = (Sanitize-Room $room $player.id) }
      continue
    }

    # Archivos estáticos
    $reqPath = $path.TrimStart('/')
    if ([string]::IsNullOrWhiteSpace($reqPath)) { $reqPath = 'index.html' }
    $rel = $reqPath -replace '/', '\'
    $fullPath = [System.IO.Path]::GetFullPath((Join-Path $root $rel))

    if (-not $fullPath.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $fullPath -PathType Leaf)) {
      $ctx.Response.StatusCode = 404
      $ctx.Response.Close()
      continue
    }

    $ext = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
    $ctx.Response.ContentType = if ($mimeTypes.ContainsKey($ext)) { $mimeTypes[$ext] } else { 'application/octet-stream' }
    $ctx.Response.AddHeader('Cache-Control', 'no-store, must-revalidate')
    $bytes = [System.IO.File]::ReadAllBytes($fullPath)
    $ctx.Response.ContentLength64 = $bytes.Length
    $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    $ctx.Response.Close()
    } catch {
      Write-Host "Request error: $_"
      try { Send-Json $ctx 500 @{ error = "$_" } } catch {}
    }
  }
} finally {
  $listener.Stop()
}
